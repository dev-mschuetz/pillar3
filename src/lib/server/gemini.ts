/** Thrown when Gemini is overloaded or rate limited even after retrying. */
export class ModelUnavailableError extends Error {}

/** Thrown when the Gemini quota is used up; retrying does not help. */
export class ModelQuotaError extends Error {}

const RETRY_DELAYS_MS = [500, 1500];

/**
 * Run a Gemini call, retrying overload and rate-limit errors (429, 5xx).
 * A used-up quota fails immediately with ModelQuotaError.
 */
export async function withRetry<T>(call: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await call();
		} catch (e) {
			const status = (e as { status?: number })?.status;
			const message = (e as Error).message;
			if (status === 429 && /quota/i.test(message)) {
				console.error(`Gemini quota exhausted: ${message}`);
				throw new ModelQuotaError(message);
			}
			const transient = status === 429 || (typeof status === 'number' && status >= 500);
			if (!transient) throw e;
			if (attempt >= RETRY_DELAYS_MS.length) {
				console.error(`Gemini unavailable after retries: ${message}`);
				throw new ModelUnavailableError(message);
			}
			await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
		}
	}
}
