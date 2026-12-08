import { readFile, readdir } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy, type PlatformProxy } from 'wrangler';
import { getDb, type Db } from '#lib/server/db/index.ts';
import { account, user } from '#lib/server/db/auth.schema.ts';
import { messageTemplate, product, setting } from '#lib/server/db/crm.schema.ts';
import { eq } from 'drizzle-orm';
import {
	buildCreateAdminSql,
	buildUpdateAdminSql,
	validateAdminBootstrapInput
} from './admin-bootstrap.ts';
import { createAuth } from './auth.ts';
import { hashPassword } from './password.ts';

vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://crm.example',
	BETTER_AUTH_SECRET: 'dummy-secret-for-admin-bootstrap-tests-32chars',
	GOOGLE_AUTH_ENABLED: 'false',
	GOOGLE_CLIENT_ID: '',
	GOOGLE_CLIENT_SECRET: '',
	ALLOWED_EMAILS: ''
}));

vi.mock('$app/server', () => ({
	getRequestEvent: () => undefined
}));

let platform: PlatformProxy<{ DB: D1Database }> | undefined;
let d1: D1Database;
let db: Db;

async function execStatements(sql: string) {
	const statements = sql
		.split(';')
		.map((s) => s.trim())
		.filter(Boolean);
	await d1.batch(statements.map((s) => d1.prepare(s)));
}

beforeAll(async () => {
	platform = await getPlatformProxy<{ DB: D1Database }>({
		configPath: './wrangler.jsonc',
		persist: false,
		remoteBindings: false,
		envFiles: []
	});
	d1 = platform.env.DB;
	db = getDb(d1);
	const migrations = (await readdir('drizzle')).filter((name) => name.endsWith('.sql')).sort();
	for (const file of migrations) {
		const sql = await readFile(`drizzle/${file}`, 'utf8');
		await d1.batch(sql.split('--> statement-breakpoint').map((s) => d1.prepare(s.trim())));
	}
}, 15_000);

afterAll(async () => {
	await platform?.dispose();
});

describe('Admin bootstrap SQL & D1 integration', () => {
	it('validates and normalizes admin input while redacting password on errors', () => {
		const valid = validateAdminBootstrapInput({
			name: "O'Connor Admin",
			email: 'Admin@Example.COM',
			username: 'Boss.Admin',
			password: 'secret-password-1'
		});
		expect(valid).toEqual({
			ok: true,
			data: {
				name: "O'Connor Admin",
				email: 'admin@example.com',
				username: 'boss.admin',
				password: 'secret-password-1',
				role: 'admin'
			}
		});

		const invalid = validateAdminBootstrapInput({
			name: 'Admin',
			email: 'not-an-email',
			username: 'ab',
			password: '123'
		});
		expect(invalid.ok).toBe(false);
		if (!invalid.ok) {
			expect(invalid.errors).toEqual({
				email: 'invalid',
				username: 'too_short',
				password: 'too_short'
			});
			expect(invalid.values.password).toBeUndefined();
		}
	});

	it('creates an admin user that provisions CRM defaults and signs in via username/email', async () => {
		const passwordHash = await hashPassword('admin-secret-123');
		const sql = buildCreateAdminSql({
			userId: 'adm-boot-1',
			accountId: 'acc-boot-1',
			name: "O'Connor Admin",
			email: 'admin@example.com',
			username: 'boss.admin',
			passwordHash,
			nowMs: 1_700_000_000_000
		});
		await execStatements(sql);

		const [createdUser] = await db.select().from(user).where(eq(user.id, 'adm-boot-1'));
		expect(createdUser).toMatchObject({
			id: 'adm-boot-1',
			name: "O'Connor Admin",
			email: 'admin@example.com',
			username: 'boss.admin',
			role: 'admin',
			emailVerified: true,
			banned: false
		});

		const settings = await db.select().from(setting).where(eq(setting.ownerId, 'adm-boot-1'));
		const products = await db.select().from(product).where(eq(product.ownerId, 'adm-boot-1'));
		const templates = await db
			.select()
			.from(messageTemplate)
			.where(eq(messageTemplate.ownerId, 'adm-boot-1'));
		expect(settings).toHaveLength(1);
		expect(products).toHaveLength(1);
		expect(templates).toHaveLength(5);

		const auth = createAuth(db);
		expect(auth.options.socialProviders).toBeUndefined();

		const byUsername = await auth.api.signInUsername({
			body: { username: 'Boss.Admin', password: 'admin-secret-123' },
			headers: new Headers()
		});
		expect(byUsername.user.id).toBe('adm-boot-1');
		expect((byUsername.user as { role?: string }).role).toBe('admin');

		const byEmail = await auth.api.signInEmail({
			body: { email: 'admin@example.com', password: 'admin-secret-123' },
			headers: new Headers()
		});
		expect(byEmail.user.id).toBe('adm-boot-1');
	});

	it('promotes an existing user without a credential account and rotates password on re-run', async () => {
		await d1
			.prepare('INSERT INTO "user" (id, name, email, role) VALUES (?, ?, ?, ?)')
			.bind('legacy-u1', 'Legacy User', 'legacy@example.com', 'user')
			.run();

		const firstHash = await hashPassword('first-pass-123');
		await execStatements(
			buildUpdateAdminSql({
				userId: 'legacy-u1',
				accountId: 'acc-legacy-1',
				name: 'Promoted Admin',
				username: 'promoted.admin',
				passwordHash: firstHash,
				hasCredentialAccount: false,
				nowMs: 1_700_000_001_000
			})
		);

		const secondHash = await hashPassword('rotated-pass-456');
		await execStatements(
			buildUpdateAdminSql({
				userId: 'legacy-u1',
				accountId: 'acc-legacy-2',
				name: 'Promoted Admin',
				username: 'promoted.admin',
				passwordHash: secondHash,
				hasCredentialAccount: true,
				nowMs: 1_700_000_002_000
			})
		);

		const accounts = await db.select().from(account).where(eq(account.userId, 'legacy-u1'));
		expect(accounts).toHaveLength(1);

		const auth = createAuth(db);
		const signIn = await auth.api.signInUsername({
			body: { username: 'promoted.admin', password: 'rotated-pass-456' },
			headers: new Headers()
		});
		expect(signIn.user.id).toBe('legacy-u1');
		expect((signIn.user as { role?: string }).role).toBe('admin');
	});
});
