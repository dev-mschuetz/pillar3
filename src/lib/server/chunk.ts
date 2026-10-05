import { DOMParser, type Element, type Node } from '@xmldom/xmldom';
import type { Chunk } from '../types';

export const LAW_NAME = 'BVV 3';
export const MAX_ARTICLE_CHARS = 1500;

export type Paragraph = { num: string | null; text: string };
export type Article = { ref: string; title: string; paragraphs: Paragraph[] };
export type ChunkMode = 'auto' | 'article' | 'paragraph';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const SKIP = new Set(['authorialNote']);
// Elements that start a new line in the extracted text.
const BLOCK = new Set(['p', 'item', 'listIntroduction', 'blockList', 'paragraph', 'content']);

function children(el: Element, name: string): Element[] {
	const out: Element[] = [];
	for (let n = el.firstChild; n; n = n.nextSibling) {
		if (n.nodeType === ELEMENT_NODE && (n as Element).localName === name) out.push(n as Element);
	}
	return out;
}

/** Text content without footnotes, with line breaks between block elements. */
function text(node: Node): string {
	if (node.nodeType === TEXT_NODE) return node.nodeValue ?? '';
	if (node.nodeType !== ELEMENT_NODE) return '';
	const el = node as Element;
	if (SKIP.has(el.localName ?? '')) return '';
	if (el.localName === 'br') return ' ';
	let s = '';
	for (let n = el.firstChild; n; n = n.nextSibling) s += text(n);
	// Keep list labels on the same line as their text: 'a. die gebundene ...'
	if (el.localName === 'item') s = s.replace(/\s*\n\s*/g, ' ');
	return BLOCK.has(el.localName ?? '') ? `\n${s}\n` : s;
}

function clean(s: string): string {
	return s
		.split('\n')
		.map((line) => line.replace(/\s+/g, ' ').trim())
		.filter((line) => line && !/^[a-z]\d*\. …$/.test(line)) // repealed list items
		.join('\n');
}

const isRepealed = (s: string) => s === '' || /^(…|\.\.\.)$/.test(s);

/** Parse a fedlex Akoma Ntoso XML into articles. Repealed articles are dropped. */
export function parseArticles(xml: string): Article[] {
	const doc = new DOMParser().parseFromString(xml, 'text/xml');
	const articles: Article[] = [];
	const all = doc.getElementsByTagName('article');
	for (let i = 0; i < all.length; i++) {
		const el = all[i];
		const numEl = children(el, 'num')[0];
		// '<b>Art. 2</b><i>a</i>' -> 'Art. 2a'
		const rawNum = numEl ? text(numEl).replace(/\s+/g, '') : '';
		const m = rawNum.match(/^Art\.?(\d+[a-z]*)/i);
		if (!m) throw new Error(`Cannot parse article number: "${rawNum}"`);
		const ref = `Art. ${m[1]}`;
		const headingEl = children(el, 'heading')[0];
		const title = headingEl ? clean(text(headingEl)).replace(/\n/g, ' ') : '';

		const paraEls = children(el, 'paragraph');
		let paragraphs: Paragraph[];
		if (paraEls.length) {
			paragraphs = paraEls.map((p) => {
				const pNum = children(p, 'num')[0];
				const num = pNum ? clean(text(pNum)) || null : null;
				const body = clean(
					children(p, 'content')
						.map((c) => text(c))
						.join('\n')
				);
				return { num, text: body };
			});
		} else {
			// Article without numbered paragraphs: everything except num/heading.
			let body = '';
			for (let n = el.firstChild; n; n = n.nextSibling) {
				const name = n.nodeType === ELEMENT_NODE ? (n as Element).localName : '';
				if (name !== 'num' && name !== 'heading') body += text(n);
			}
			paragraphs = [{ num: null, text: clean(body) }];
		}
		paragraphs = paragraphs.filter((p) => !isRepealed(p.text));
		if (paragraphs.length === 0) continue;
		articles.push({ ref, title, paragraphs });
	}
	return articles;
}

export function documentTitle(xml: string): string {
	const doc = new DOMParser().parseFromString(xml, 'text/xml');
	const t = doc.getElementsByTagName('docTitle')[0];
	return t ? clean(text(t)).replace(/\n/g, ' ') : LAW_NAME;
}

function header(ref: string, title: string): string {
	return title ? `${LAW_NAME}, ${ref} – ${title}` : `${LAW_NAME}, ${ref}`;
}

function paragraphText(p: Paragraph): string {
	return p.num ? `${p.num} ${p.text}` : p.text;
}

/**
 * auto:      one chunk per article; split by paragraph if longer than MAX_ARTICLE_CHARS.
 * article:   always one chunk per article.
 * paragraph: always one chunk per paragraph (if the article has numbered paragraphs).
 * Every chunk is prefixed with the law name, article ref and title so it stands alone.
 */
export function chunkArticles(articles: Article[], mode: ChunkMode = 'auto'): Chunk[] {
	const chunks: Chunk[] = [];
	for (const a of articles) {
		const body = a.paragraphs.map(paragraphText).join('\n');
		const numbered = a.paragraphs.length > 1 && a.paragraphs.every((p) => p.num);
		const split =
			numbered && (mode === 'paragraph' || (mode === 'auto' && body.length > MAX_ARTICLE_CHARS));
		if (!split) {
			chunks.push({ articleRef: a.ref, content: `${header(a.ref, a.title)}\n${body}` });
			continue;
		}
		for (const p of a.paragraphs) {
			const ref = `${a.ref} Abs. ${p.num}`;
			chunks.push({ articleRef: ref, content: `${header(ref, a.title)}\n${p.text}` });
		}
	}
	return chunks;
}
