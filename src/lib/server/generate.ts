import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import { withRetry } from './gemini';

export const NOT_COVERED_ANSWER =
	'Diese Frage wird von der BVV 3 nicht beantwortet. Ich kann nur Fragen zur Verordnung über die steuerliche Abzugsberechtigung für Beiträge an anerkannte Vorsorgeformen (Säule 3a) beantworten.';

export function buildPrompt(question: string, excerpts: { articleRef: string; content: string }[]): string {
	const auszuege = excerpts.map((e) => `[${e.articleRef}] ${e.content}`).join('\n\n');
	return `Du beantwortest Fragen zur Säule 3a ausschliesslich anhand der folgenden
Auszüge aus der BVV 3. Regeln:
- Nutze nur die Auszüge. Kein Allgemeinwissen.
- Belege jede Aussage mit dem Artikel in eckigen Klammern, z.B. [Art. 7].
- Wenn die Auszüge die Frage nicht beantworten, sag das in einem Satz.
- Antworte kurz, in der Sprache der Frage. Keine Rechtsberatung.

Auszüge:
${auszuege}

Frage: ${question}`;
}

export async function generateAnswer(ai: GoogleGenAI, model: string, prompt: string): Promise<string> {
	return withRetry(async () => {
		const res = await ai.models.generateContent({
			model,
			contents: prompt,
			config: { temperature: 0.1, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
		});
		const text = res.text?.trim();
		if (!text) throw new Error('Empty response from model');
		return text;
	});
}

/**
 * Remove citations to articles that were not retrieved, so the UI never links to
 * something the model invented. A citation is kept if it is the same as, broader than
 * ([Art. 3] for a retrieved Art. 3 Abs. 2) or inside ([Art. 7 Abs. 1] for a retrieved
 * Art. 7) a retrieved chunk.
 */
export function filterCitations(answer: string, retrievedRefs: string[]): string {
	const isRetrieved = (ref: string) =>
		retrievedRefs.some((r) => r === ref || r.startsWith(`${ref} `) || ref.startsWith(`${r} `));
	return answer
		.replace(/\s?\[(Art\.[^\]]*)\]/g, (whole, inner: string) => {
			const kept = inner
				.split(/\s*[,;]\s*/)
				.map((s) => s.trim())
				.map((s) => (s.startsWith('Art.') ? s : `Art. ${s}`))
				.filter(isRetrieved);
			return kept.length ? `${whole.startsWith(' ') ? ' ' : ''}${kept.map((k) => `[${k}]`).join(' ')}` : '';
		})
		.trim();
}
