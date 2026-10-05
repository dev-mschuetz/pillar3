import { defineEnvVars } from '@sveltejs/kit/env';

const required = (name: string) => (value: string | undefined) => {
	if (!value) throw new Error(`${name} must be set`);
	return value;
};

// All server-only ($app/env/private), read at runtime.
export const variables = defineEnvVars({
	GEMINI_API_KEY: { schema: required('GEMINI_API_KEY') },
	GEMINI_GENERATION_MODEL: { schema: required('GEMINI_GENERATION_MODEL') },
	GEMINI_EMBEDDING_MODEL: { schema: (v) => v || 'gemini-embedding-001' },
	SUPABASE_URL: { schema: required('SUPABASE_URL') },
	SUPABASE_SERVICE_ROLE_KEY: { schema: required('SUPABASE_SERVICE_ROLE_KEY') },
	IP_HASH_SALT: { schema: required('IP_HASH_SALT') }
});
