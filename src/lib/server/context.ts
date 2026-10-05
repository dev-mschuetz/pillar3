import {
	GEMINI_API_KEY,
	GEMINI_EMBEDDING_MODEL,
	GEMINI_GENERATION_MODEL,
	IP_HASH_SALT,
	SUPABASE_SERVICE_ROLE_KEY,
	SUPABASE_URL
} from '$app/env/private';
import { GoogleGenAI } from '@google/genai';
import { createDb } from './db';

export const db = createDb(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
export const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
export const models = { embedding: GEMINI_EMBEDDING_MODEL, generation: GEMINI_GENERATION_MODEL };
export const ipHashSalt = IP_HASH_SALT;
