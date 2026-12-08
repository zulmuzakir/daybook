import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.ts';

describe('PBKDF2 password hashing', () => {
	it('hashes with unique random salts and verifies matching passwords', async () => {
		const a = await hashPassword('correct-horse-battery');
		const b = await hashPassword('correct-horse-battery');
		expect(a).not.toBe(b);
		expect(a.startsWith('pbkdf2-sha256$100000$')).toBe(true);
		expect(await verifyPassword({ hash: a, password: 'correct-horse-battery' })).toBe(true);
		expect(await verifyPassword({ hash: b, password: 'correct-horse-battery' })).toBe(true);
	});

	it('normalizes Unicode passwords with NFKC before hashing and verifying', async () => {
		const hash = await hashPassword('ﬁancée-123');
		expect(await verifyPassword({ hash, password: 'fiancée-123' })).toBe(true);
		expect(await verifyPassword({ hash, password: 'fiance\u0301e-123' })).toBe(true);
	});

	it('rejects wrong passwords and malformed stored hashes', async () => {
		const hash = await hashPassword('super-secret-pass');
		expect(await verifyPassword({ hash, password: 'wrong-password' })).toBe(false);
		expect(await verifyPassword({ hash: 'not-a-valid-hash', password: 'x' })).toBe(false);
		expect(await verifyPassword({ hash: 'scrypt$100000$aa$bb', password: 'x' })).toBe(false);
		expect(
			await verifyPassword({ hash: 'pbkdf2-sha256$999$AAAAAAAAAAAAAAAAAAAAAA==$bb', password: 'x' })
		).toBe(false);
		expect(
			await verifyPassword({
				hash: 'pbkdf2-sha256$100000$not-base64$not-base64',
				password: 'x'
			})
		).toBe(false);
	});
});
