import { Marked } from 'marked';
import type { Source } from './types';

// Model output is untrusted: escape raw HTML and drop links/images, so the only
// anchors in the result are the citation links we add ourselves.
const marked = new Marked({
	gfm: true,
	breaks: true,
	renderer: {
		html: ({ text }) => escape(text),
		link({ tokens }) {
			return this.parser.parseInline(tokens);
		},
		image: () => ''
	}
});

function escape(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Index of the source a citation points to: exact match, or the article/paragraph containing it. */
export function sourceIndex(ref: string, sources: Source[]): number {
	const exact = sources.findIndex((s) => s.articleRef === ref);
	if (exact !== -1) return exact;
	return sources.findIndex((s) => ref.startsWith(`${s.articleRef} `) || s.articleRef.startsWith(`${ref} `));
}

/** Render the answer and turn [Art. X] citations into links to the matching source card. */
export function renderAnswer(answer: string, sources: Source[], idPrefix: string): string {
	const html = marked.parse(answer, { async: false });
	return html.replace(/\[(Art\.[^\]<]*)\]/g, (whole, ref: string) => {
		const i = sourceIndex(ref, sources);
		if (i === -1) return whole;
		return `<a href="#${idPrefix}-${i}" data-source="${idPrefix}-${i}" class="link link-primary no-underline font-medium">[${ref}]</a>`;
	});
}
