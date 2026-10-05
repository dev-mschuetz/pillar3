import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function createDb(url: string | undefined, serviceRoleKey: string | undefined): SupabaseClient {
	if (!url || !serviceRoleKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
	return createClient(url, serviceRoleKey, {
		auth: { persistSession: false, autoRefreshToken: false }
	});
}
