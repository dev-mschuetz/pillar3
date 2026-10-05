import { createHash } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import type { AskResponse } from '#lib/types.ts';
import { ai, db, ipHashSalt, models } from '#lib/server/context.ts';
import { embed } from '#lib/server/embed.ts';
import { articleUrl, searchChunks } from '#lib/server/search.ts';
import { NOT_COVERED_ANSWER, buildPrompt, filterCitations, generateAnswer } from '#lib/server/generate.ts';
import { ModelQuotaError, ModelUnavailableError } from '#lib/server/gemini.ts';
import type { RequestHandler } from './$types';

const MATCH_COUNT = 5;
const SIMILARITY_THRESHOLD = 0.65; // in-scope ~0.72+, out-of-scope 0.52-0.66 in manual tests; tune with npm run eval
const DAILY_LIMIT = 50;

/** Turn Gemini quota/overload errors into a 503 with a message the UI can show. */
async function gemini<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (e) {
		if (e instanceof ModelQuotaError) {
			error(503, 'Das Kontingent des Sprachmodells ist aufgebraucht. Bitte später nochmals versuchen.');
		}
		if (e instanceof ModelUnavailableError) {
			error(503, 'Das Sprachmodell ist gerade überlastet. Bitte in einem Moment nochmals versuchen.');
		}
		throw e;
	}
}

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	const started = Date.now();

	const body = await request.json().catch(() => null);
	const question = typeof body?.question === 'string' ? body.question.trim() : '';
	if (question.length < 3 || question.length > 500) {
		error(400, 'Die Frage muss zwischen 3 und 500 Zeichen lang sein.');
	}

	const ipHash = createHash('sha256').update(`${ipHashSalt}:${getClientAddress()}`).digest('hex');
	const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
	const { count, error: countErr } = await db
		.from('queries')
		.select('id', { count: 'exact', head: true })
		.eq('ip_hash', ipHash)
		.gte('created_at', since);
	if (countErr) throw new Error(`rate limit check failed: ${countErr.message}`);
	if ((count ?? 0) >= DAILY_LIMIT) error(429, 'Tageslimit erreicht. Bitte morgen wieder versuchen.');

	const [queryEmbedding] = await gemini(() => embed(ai, models.embedding, [question], 'RETRIEVAL_QUERY'));
	const matches = await searchChunks(db, queryEmbedding, MATCH_COUNT);

	const covered = matches.length > 0 && matches[0].similarity >= SIMILARITY_THRESHOLD;
	let answer = NOT_COVERED_ANSWER;
	if (covered) {
		const excerpts = matches.map((m) => ({ articleRef: m.article_ref, content: m.content }));
		const raw = await gemini(() => generateAnswer(ai, models.generation, buildPrompt(question, excerpts)));
		answer = filterCitations(raw, matches.map((m) => m.article_ref)) || NOT_COVERED_ANSWER;
	}

	const { data: row, error: insErr } = await db
		.from('queries')
		.insert({
			question,
			answer,
			chunk_ids: matches.map((m) => m.id),
			similarities: matches.map((m) => m.similarity),
			latency_ms: Date.now() - started,
			ip_hash: ipHash
		})
		.select('id')
		.single();
	if (insErr) throw new Error(`queries insert failed: ${insErr.message}`);

	const response: AskResponse = {
		queryId: row.id,
		answer,
		sources: covered
			? matches.map((m) => ({
					articleRef: m.article_ref,
					content: m.content,
					url: articleUrl(m.source_url, m.article_ref),
					similarity: m.similarity
				}))
			: []
	};
	return json(response);
};
