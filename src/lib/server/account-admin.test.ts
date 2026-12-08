import { readFile, readdir } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy, type PlatformProxy } from 'wrangler';
import { getDb, type Db } from '#lib/server/db/index.ts';
import { account, session, user } from '#lib/server/db/auth.schema.ts';
import { createCustomer } from '#lib/server/crm/customers.ts';
import { createOrder } from '#lib/server/crm/orders.ts';
import { createProduct, listProducts } from '#lib/server/crm/settings.ts';
import { parseForm } from '#lib/server/crm/form.ts';
import { createAuth, type AuthUser } from './auth.ts';
import {
	PASSWORD_REDACT_FIELDS,
	adminCreateUserSchema,
	changePasswordSchema,
	setPasswordSchema
} from './auth-schemas.ts';
import {
	checkAdminTargetAction,
	deleteUserAndCrmData,
	isUsernameTaken,
	loadAccountSecurity,
	loadAdminUsers,
	requireAdmin,
	revokeOwnedSession
} from './account-admin.ts';

vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://crm.example',
	BETTER_AUTH_SECRET: 'dummy-secret-for-auth-configuration-tests-32chars',
	GOOGLE_AUTH_ENABLED: 'true',
	GOOGLE_CLIENT_ID: 'dummy-google-client',
	GOOGLE_CLIENT_SECRET: 'dummy-google-secret',
	ALLOWED_EMAILS: 'adm1@example.com'
}));

vi.mock('$app/server', () => ({
	getRequestEvent: () => undefined
}));

let platform: PlatformProxy<{ DB: D1Database }> | undefined;
let d1: D1Database;
let db: Db;

async function insertUser({
	id,
	email,
	username = null,
	role = 'user',
	banned = false,
	banExpires = null
}: {
	id: string;
	email: string;
	username?: string | null;
	role?: string;
	banned?: boolean;
	banExpires?: number | null;
}) {
	await d1
		.prepare(
			'INSERT INTO "user" (id, name, email, username, role, banned, ban_expires) VALUES (?, ?, ?, ?, ?, ?, ?)'
		)
		.bind(id, id, email, username, role, banned ? 1 : 0, banExpires)
		.run();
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

describe('Admin guards and auth schemas', () => {
	it('enforces admin role and blocks self or last-admin modifications', () => {
		expect(() => requireAdmin({ db, auth: null! })).toThrow();
		expect(() =>
			requireAdmin({
				db,
				auth: null!,
				user: { id: 'u1', role: 'user' } as AuthUser
			})
		).toThrow();
		const adminUser = { id: 'a1', role: 'admin' } as AuthUser;
		expect(requireAdmin({ db, auth: null!, user: adminUser })).toBe(adminUser);

		expect(
			checkAdminTargetAction({
				actorId: 'a1',
				targetId: 'a1',
				targetIsAdmin: true,
				targetIsBanned: false,
				activeAdminCount: 2,
				action: 'ban'
			})
		).toBe('self_action');

		expect(
			checkAdminTargetAction({
				actorId: 'a1',
				targetId: 'a2',
				targetIsAdmin: true,
				targetIsBanned: false,
				activeAdminCount: 1,
				action: 'demote'
			})
		).toBe('last_admin');

		expect(
			checkAdminTargetAction({
				actorId: 'a1',
				targetId: 'u2',
				targetIsAdmin: false,
				targetIsBanned: false,
				activeAdminCount: 1,
				action: 'delete'
			})
		).toBeNull();
	});

	it('validates passwords/usernames and redacts password fields on validation failure', () => {
		const pwFd = new FormData();
		pwFd.set('newPassword', 'short');
		pwFd.set('confirmPassword', 'other');
		const pwRes = parseForm(pwFd, setPasswordSchema, { redact: PASSWORD_REDACT_FIELDS });
		expect(pwRes).toEqual({
			ok: false,
			errors: { newPassword: 'too_short', confirmPassword: 'mismatch' },
			values: {}
		});

		const changeFd = new FormData();
		changeFd.set('currentPassword', 'secret-123');
		changeFd.set('newPassword', 'new-secret-123');
		changeFd.set('confirmPassword', 'mismatch-123');
		const changeRes = parseForm(changeFd, changePasswordSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		expect(changeRes).toEqual({
			ok: false,
			errors: { confirmPassword: 'mismatch' },
			values: {}
		});

		const createFd = new FormData();
		createFd.set('name', 'Rani');
		createFd.set('email', 'Rani@Example.COM');
		createFd.set('username', 'Rani.CS');
		createFd.set('password', 'pass-1234');
		createFd.set('role', 'user');
		expect(parseForm(createFd, adminCreateUserSchema, { redact: PASSWORD_REDACT_FIELDS })).toEqual({
			ok: true,
			data: {
				name: 'Rani',
				email: 'rani@example.com',
				username: 'rani.cs',
				password: 'pass-1234',
				role: 'user'
			}
		});

		const missingUsernameFd = new FormData();
		missingUsernameFd.set('name', 'Rani');
		missingUsernameFd.set('email', 'rani@example.com');
		missingUsernameFd.set('password', 'pass-1234');
		missingUsernameFd.set('role', 'user');
		const missingRes = parseForm(missingUsernameFd, adminCreateUserSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		expect(missingRes.ok).toBe(false);
		if (!missingRes.ok) {
			expect(missingRes.errors.username).toBe('required');
			expect(missingRes.values.password).toBeUndefined();
		}
	});
});

describe('D1 account security and admin data access', () => {
	it('loads user providers/sessions and safely isolates session revocation', async () => {
		await insertUser({ id: 'adm1', email: 'adm1@example.com', username: 'adm1', role: 'admin' });
		await insertUser({ id: 'cs1', email: 'cs1@example.com', username: 'cs1', role: 'user' });
		await insertUser({
			id: 'banned1',
			email: 'banned1@example.com',
			username: 'banned1',
			role: 'user',
			banned: true,
			banExpires: Date.now() + 60_000
		});

		await db.insert(account).values([
			{ id: 'acc1', accountId: 'adm1', providerId: 'google', userId: 'adm1' },
			{ id: 'acc2', accountId: 'adm1', providerId: 'credential', userId: 'adm1', password: 'h' },
			{ id: 'acc3', accountId: 'cs1', providerId: 'credential', userId: 'cs1', password: 'h' }
		]);

		const future = new Date(Date.now() + 60_000);
		const past = new Date(Date.now() - 60_000);
		await db.insert(session).values([
			{
				id: 's-adm-1',
				token: 'tok-secret-1',
				userId: 'adm1',
				expiresAt: future,
				updatedAt: future,
				ipAddress: '1.1.1.1',
				userAgent: 'Mozilla/5.0'
			},
			{
				id: 's-adm-expired',
				token: 'tok-secret-2',
				userId: 'adm1',
				expiresAt: past,
				updatedAt: past
			},
			{
				id: 's-cs-1',
				token: 'tok-secret-3',
				userId: 'cs1',
				expiresAt: future,
				updatedAt: future
			}
		]);

		const sec = await loadAccountSecurity(db, 'adm1', 's-adm-1');
		expect(sec.hasPassword).toBe(true);
		expect(sec.hasGoogle).toBe(true);
		expect(sec.sessions).toHaveLength(1);
		expect(sec.sessions[0]).toMatchObject({ id: 's-adm-1', isCurrent: true });
		expect('token' in sec.sessions[0]).toBe(false);

		expect(await revokeOwnedSession(db, 'cs1', 's-adm-1')).toBe(false);
		expect(await revokeOwnedSession(db, 'adm1', 's-adm-1')).toBe(true);

		const list = await loadAdminUsers(db);
		expect(list.find((u) => u.id === 'adm1')).toMatchObject({
			role: 'admin',
			hasPassword: true,
			hasGoogle: true,
			activeSessions: 0,
			banned: false
		});
		expect(list.find((u) => u.id === 'banned1')?.banned).toBe(true);
		expect(await isUsernameTaken(db, 'CS1')).toBe(true);
		expect(await isUsernameTaken(db, 'cs1', 'cs1')).toBe(false);
	});

	it('deletes a user along with owned CRM orders and products without FK failures', async () => {
		await insertUser({ id: 'del1', email: 'del1@example.com', username: 'del1', role: 'user' });
		await insertUser({ id: 'keep1', email: 'keep1@example.com', username: 'keep1', role: 'user' });
		const delCrm = { db, ownerId: 'del1' };
		const keepCrm = { db, ownerId: 'keep1' };

		const prodRes = await createProduct(delCrm, {
			name: 'Custom Tea',
			unitLabel: 'box',
			servingsPerUnit: 10,
			price: 50000,
			active: true
		});
		expect(prodRes.ok).toBe(true);
		const products = await listProducts(delCrm);
		const prod = products.find((p) => p.name === 'Custom Tea');
		if (!prod) throw new Error('expected product');
		const cust = await createCustomer(
			delCrm,
			{ name: 'Buyer', phone: '628111111111', dosePerDay: 1, notes: null },
			'2025-05-01'
		);
		if (!('id' in cust)) throw new Error('expected customer');
		await createOrder(delCrm, {
			customerId: cust.id,
			productId: prod.id,
			orderDate: '2025-05-01',
			qty: 2,
			dosePerDay: 1,
			totalPaid: 100000,
			note: null
		});

		await createCustomer(
			keepCrm,
			{ name: 'Kept Buyer', phone: '628222222222', dosePerDay: 1, notes: null },
			'2025-05-01'
		);

		await deleteUserAndCrmData(db, 'del1');

		const remainingUsers = await db.select({ id: user.id }).from(user);
		expect(remainingUsers.map((u) => u.id)).not.toContain('del1');
		expect(remainingUsers.map((u) => u.id)).toContain('keep1');
	});

	it('creates users via admin API, signs in via username/email, and enforces bans on D1', async () => {
		const auth = createAuth(db);
		const adminHeaders = new Headers({ cookie: '' });
		// Set password for seeded admin `adm1`, sign in as `adm1`, then create & manage `cs2`.
		await auth.api.createUser({
			body: {
				email: 'cs2@example.com',
				password: 'initial-password-1',
				name: 'CS Two',
				role: 'user',
				data: { username: 'cs2.agent' }
			}
		});

		const byUsername = await auth.api.signInUsername({
			body: { username: 'CS2.Agent', password: 'initial-password-1' },
			headers: adminHeaders
		});
		expect(byUsername.user.email).toBe('cs2@example.com');
		expect(byUsername.token).toBeTruthy();

		const byEmail = await auth.api.signInEmail({
			body: { email: 'cs2@example.com', password: 'initial-password-1' },
			headers: adminHeaders
		});
		expect(byEmail.user.id).toBe(byUsername.user.id);

		// Ban user directly via DB/session check: verify session creation hook rejects banned users.
		await d1.prepare('UPDATE "user" SET banned = 1 WHERE id = ?').bind(byUsername.user.id).run();
		await expect(
			auth.api.signInUsername({
				body: { username: 'cs2.agent', password: 'initial-password-1' },
				headers: adminHeaders
			})
		).rejects.toThrow();
	});
});
