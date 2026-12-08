const ALGORITHM = 'pbkdf2-sha256';
/** Cloudflare Workers (`workerd`) caps Web Crypto PBKDF2 at 100,000 iterations. */
const ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const MIN_ITERATIONS = 10_000;

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary);
}

function fromBase64(encoded: string): Uint8Array | null {
	try {
		const binary = atob(encoded);
		const out = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
		return out;
	} catch {
		return null;
	}
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
	const keyMaterial = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(password.normalize('NFKC')),
		{ name: 'PBKDF2' },
		false,
		['deriveBits']
	);
	const saltBuffer = new Uint8Array(salt).buffer;
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', salt: saltBuffer, iterations, hash: 'SHA-256' },
		keyMaterial,
		HASH_BYTES * 8
	);
	return new Uint8Array(bits);
}

/**
 * Hashes a password with Web Crypto PBKDF2-SHA256 so Cloudflare Workers never hits pure-JS scrypt
 * CPU ceilings or requires `nodejs_compat`.
 */
export async function hashPassword(password: string): Promise<string> {
	const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
	const derived = await derive(password, salt, ITERATIONS);
	return `${ALGORITHM}$${ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

export async function verifyPassword({
	hash,
	password
}: {
	hash: string;
	password: string;
}): Promise<boolean> {
	const parts = hash.split('$');
	if (parts.length !== 4) return false;
	const [alg, iterRaw, saltB64, expectedB64] = parts;
	if (alg !== ALGORITHM) return false;
	const iterations = Number(iterRaw);
	if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > ITERATIONS) {
		return false;
	}
	const salt = fromBase64(saltB64);
	const expected = fromBase64(expectedB64);
	if (!salt || !expected || salt.length !== SALT_BYTES || expected.length !== HASH_BYTES) {
		return false;
	}
	const derived = await derive(password, salt, iterations);
	return constantTimeEqual(derived, expected);
}
