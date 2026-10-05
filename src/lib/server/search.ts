import type { SupabaseClient } from '@supabase/supabase-js';

export type Match = {
	id: string;
	article_ref: string;
	content: string;
	source_url: string;
	similarity: number;
};

export async function searchChunks(db: SupabaseClient, embedding: number[], matchCount = 5): Promise<Match[]> {
	const { data, error } = await db.rpc('match_chunks', {
		query_embedding: JSON.stringify(embedding),
		match_count: matchCount
	});
	if (error) throw new Error(`match_chunks failed: ${error.message}`);
	return data as Match[];
}

/** 'Art. 3a Abs. 2' -> fedlex anchor 'art_3_a' */
export function articleUrl(sourceUrl: string, articleRef: string): string {
	const m = articleRef.match(/^Art\. (\d+)([a-z]*)/);
	if (!m) return sourceUrl;
	return `${sourceUrl}#art_${m[1]}${m[2] ? `_${m[2]}` : ''}`;
}
