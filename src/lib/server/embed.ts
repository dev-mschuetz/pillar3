import type { GoogleGenAI } from '@google/genai';
import { withRetry } from './gemini';

export const EMBEDDING_DIMS = 768;
const BATCH_SIZE = 50;

export type EmbedTask = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

// Reduced-dimension Gemini embeddings are not unit length; Google recommends normalizing.
function normalize(v: number[]): number[] {
	const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
	return norm === 0 ? v : v.map((x) => x / norm);
}

export async function embed(
	ai: GoogleGenAI,
	model: string,
	texts: string[],
	taskType: EmbedTask
): Promise<number[][]> {
	const out: number[][] = [];
	for (let i = 0; i < texts.length; i += BATCH_SIZE) {
		const batch = texts.slice(i, i + BATCH_SIZE);
		const res = await withRetry(() =>
			ai.models.embedContent({
				model,
				contents: batch,
				config: { taskType, outputDimensionality: EMBEDDING_DIMS }
			})
		);
		const embeddings = res.embeddings ?? [];
		if (embeddings.length !== batch.length) {
			throw new Error(`Expected ${batch.length} embeddings, got ${embeddings.length}`);
		}
		for (const e of embeddings) {
			if (!e.values || e.values.length !== EMBEDDING_DIMS) throw new Error('Bad embedding returned');
			out.push(normalize(e.values));
		}
	}
	return out;
}
