import { error } from '@sveltejs/kit';
import { db } from '#lib/server/context.ts';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json().catch(() => null);
	const queryId = body?.queryId;
	const helpful = body?.helpful;
	if (typeof queryId !== 'string' || !UUID.test(queryId) || typeof helpful !== 'boolean') {
		error(400, 'Ungültiges Feedback.');
	}

	const { error: dbErr } = await db
		.from('feedback')
		.upsert({ query_id: queryId, helpful, created_at: new Date().toISOString() }, { onConflict: 'query_id' });
	if (dbErr) {
		if (dbErr.code === '23503') error(404, 'Frage nicht gefunden.');
		throw new Error(`feedback upsert failed: ${dbErr.message}`);
	}
	return new Response(null, { status: 204 });
};
