/**
 * npm run ingest [-- --mode=auto|article|paragraph] [-- --refetch]
 *
 * Fetches BVV 3 (German, Akoma Ntoso XML) from fedlex, chunks it, embeds new or
 * changed chunks and upserts them into Supabase. Safe to re-run.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { createDb } from '../src/lib/server/db';
import { embed } from '../src/lib/server/embed';
import { chunkArticles, documentTitle, parseArticles, type ChunkMode } from '../src/lib/server/chunk';

const SR_NUMBER = '831.461.3';
const ELI = 'https://fedlex.data.admin.ch/eli/cc/1985/1778_1778_1778';
const SOURCE_URL = 'https://www.fedlex.admin.ch/eli/cc/1985/1778_1778_1778/de';
const RAW_DIR = 'data/raw';

const args = process.argv.slice(2);
const mode = (args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'auto') as ChunkMode;
const refetch = args.includes('--refetch');
if (!['auto', 'article', 'paragraph'].includes(mode)) throw new Error(`Unknown mode: ${mode}`);

/** Ask the fedlex SPARQL endpoint for the German XML of the newest version in force today. */
async function findCurrentXmlUrl(): Promise<{ date: string; url: string }> {
	const today = new Date().toISOString().slice(0, 10);
	const query = `PREFIX jolux: <http://data.legilux.public.lu/resource/ontology/jolux#>
SELECT ?date ?file WHERE {
  ?cons jolux:isMemberOf <${ELI}> ; jolux:dateApplicability ?date ; jolux:isRealizedBy ?expr .
  ?expr jolux:language <http://publications.europa.eu/resource/authority/language/DEU> ; jolux:isEmbodiedBy ?manif .
  ?manif jolux:isExemplifiedBy ?file ; jolux:userFormat <https://fedlex.data.admin.ch/vocabulary/user-format/xml> .
  FILTER(?date <= "${today}"^^<http://www.w3.org/2001/XMLSchema#date>)
} ORDER BY DESC(?date) LIMIT 1`;
	const res = await fetch(
		`https://fedlex.data.admin.ch/sparqlendpoint?query=${encodeURIComponent(query)}`,
		{ headers: { Accept: 'application/sparql-results+json' } }
	);
	if (!res.ok) throw new Error(`fedlex SPARQL failed: ${res.status}`);
	const json = (await res.json()) as {
		results: { bindings: { date: { value: string }; file: { value: string } }[] };
	};
	const b = json.results.bindings[0];
	if (!b) throw new Error('No German XML version of BVV 3 found on fedlex');
	return { date: b.date.value, url: b.file.value };
}

async function loadXml(): Promise<{ xml: string; file: string }> {
	mkdirSync(RAW_DIR, { recursive: true });
	let current: { date: string; url: string } | null = null;
	try {
		current = await findCurrentXmlUrl();
	} catch (e) {
		const cached = readdirSync(RAW_DIR).filter((f) => f.endsWith('.xml')).sort().pop();
		if (!cached) throw e;
		console.warn(`fedlex unreachable (${(e as Error).message}), using cached ${cached}`);
		return { xml: readFileSync(join(RAW_DIR, cached), 'utf8'), file: cached };
	}
	const file = `bvv3-${current.date.replaceAll('-', '')}-de.xml`;
	const path = join(RAW_DIR, file);
	if (refetch || !existsSync(path)) {
		console.log(`Downloading ${current.url}`);
		const res = await fetch(current.url);
		if (!res.ok) throw new Error(`Download failed: ${res.status}`);
		writeFileSync(path, await res.text());
	}
	return { xml: readFileSync(path, 'utf8'), file };
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function main() {
	const db = createDb(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
	if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY must be set');
	const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
	const embeddingModel = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

	const { xml, file } = await loadXml();
	const articles = parseArticles(xml);
	const chunks = chunkArticles(articles, mode).map((c) => ({ ...c, hash: sha256(c.content) }));
	console.log(`Parsed ${articles.length} articles from ${file} -> ${chunks.length} chunks (mode: ${mode})`);

	const { data: docRow, error: docErr } = await db
		.from('documents')
		.upsert(
			{ sr_number: SR_NUMBER, title: documentTitle(xml), source_url: SOURCE_URL, language: 'de', fetched_at: new Date().toISOString() },
			{ onConflict: 'sr_number' }
		)
		.select('id')
		.single();
	if (docErr) throw new Error(`documents upsert failed: ${docErr.message}`);
	const documentId = docRow.id as string;

	const { data: existing, error: exErr } = await db
		.from('chunks')
		.select('article_ref, content_hash')
		.eq('document_id', documentId);
	if (exErr) throw new Error(`chunks select failed: ${exErr.message}`);
	const existingHash = new Map(existing.map((r) => [r.article_ref as string, r.content_hash as string]));

	const toEmbed = chunks.filter((c) => existingHash.get(c.articleRef) !== c.hash);
	const created = toEmbed.filter((c) => !existingHash.has(c.articleRef)).length;
	const updated = toEmbed.length - created;
	const skipped = chunks.length - toEmbed.length;

	if (toEmbed.length) {
		console.log(`Embedding ${toEmbed.length} chunks with ${embeddingModel}...`);
		const vectors = await embed(ai, embeddingModel, toEmbed.map((c) => c.content), 'RETRIEVAL_DOCUMENT');
		const rows = toEmbed.map((c, i) => ({
			document_id: documentId,
			article_ref: c.articleRef,
			content: c.content,
			content_hash: c.hash,
			embedding: JSON.stringify(vectors[i])
		}));
		const { error } = await db.from('chunks').upsert(rows, { onConflict: 'document_id,article_ref' });
		if (error) throw new Error(`chunks upsert failed: ${error.message}`);
	}

	const currentRefs = new Set(chunks.map((c) => c.articleRef));
	const stale = [...existingHash.keys()].filter((r) => !currentRefs.has(r));
	if (stale.length) {
		const { error } = await db.from('chunks').delete().eq('document_id', documentId).in('article_ref', stale);
		if (error) throw new Error(`chunks delete failed: ${error.message}`);
	}

	console.log(`\nArticles parsed: ${articles.length}`);
	console.log(`Chunks created:  ${created}`);
	console.log(`Chunks updated:  ${updated}`);
	console.log(`Chunks skipped:  ${skipped}`);
	console.log(`Chunks deleted:  ${stale.length}`);
}

main().catch((e) => {
	console.error(e instanceof Error ? e.message : e);
	process.exit(1);
});
