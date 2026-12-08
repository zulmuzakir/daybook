import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import type { AuthUser } from '#lib/server/auth.ts';
import type { UserRole } from '#lib/server/auth-schemas.ts';
import { runBatch } from '#lib/server/crm/batch.ts';
import { account, session, user } from '#lib/server/db/auth.schema.ts';
import {
	activity,
	customer,
	customerOrder,
	followUp,
	messageTemplate,
	product,
	setting
} from '#lib/server/db/crm.schema.ts';
import type { Db } from '#lib/server/db/index.ts';

export interface AccountSessionItem {
	id: string;
	ipAddress: string | null;
	userAgent: string | null;
	createdAt: number;
	updatedAt: number;
	expiresAt: number;
	isCurrent: boolean;
}

export interface AccountSecurityData {
	hasPassword: boolean;
	hasGoogle: boolean;
	sessions: AccountSessionItem[];
}

export interface AdminUserRow {
	id: string;
	name: string;
	email: string;
	username: string | null;
	role: UserRole;
	banned: boolean;
	banExpires: number | null;
	hasPassword: boolean;
	hasGoogle: boolean;
	activeSessions: number;
	createdAt: number;
}

export function isAdminUser(u: Pick<AuthUser, 'role'> | null | undefined): boolean {
	return u?.role === 'admin';
}

export function requireAdmin(locals: App.Locals): AuthUser {
	if (!locals.user) throw error(401, 'Unauthorized');
	if (!isAdminUser(locals.user)) throw error(403, 'Forbidden');
	return locals.user;
}

/**
 * Deletes every CRM row belonging to `ownerId` before deleting the `user` row itself.
 * Order matters: `customer_order.product_id` uses `ON DELETE NO ACTION`, so orders must be deleted
 * before products. `session` and `account` cascade when `user` is deleted last.
 */
export async function deleteUserAndCrmData(db: Db, ownerId: string): Promise<void> {
	await runBatch(db, [
		db.delete(activity).where(eq(activity.ownerId, ownerId)),
		db.delete(followUp).where(eq(followUp.ownerId, ownerId)),
		db.delete(customerOrder).where(eq(customerOrder.ownerId, ownerId)),
		db.delete(customer).where(eq(customer.ownerId, ownerId)),
		db.delete(product).where(eq(product.ownerId, ownerId)),
		db.delete(messageTemplate).where(eq(messageTemplate.ownerId, ownerId)),
		db.delete(setting).where(eq(setting.ownerId, ownerId)),
		db.delete(user).where(eq(user.id, ownerId))
	]);
}

export async function loadAccountSecurity(
	db: Db,
	userId: string,
	currentSessionId: string
): Promise<AccountSecurityData> {
	const now = new Date();
	const [accounts, sessions] = await db.batch([
		db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId)),
		db
			.select({
				id: session.id,
				ipAddress: session.ipAddress,
				userAgent: session.userAgent,
				createdAt: session.createdAt,
				updatedAt: session.updatedAt,
				expiresAt: session.expiresAt
			})
			.from(session)
			.where(and(eq(session.userId, userId), gt(session.expiresAt, now)))
			.orderBy(desc(session.updatedAt))
	]);

	const providers = new Set(accounts.map((a) => a.providerId));
	return {
		hasPassword: providers.has('credential'),
		hasGoogle: providers.has('google'),
		sessions: sessions.map((s) => ({
			id: s.id,
			ipAddress: s.ipAddress,
			userAgent: s.userAgent,
			createdAt: s.createdAt.getTime(),
			updatedAt: s.updatedAt.getTime(),
			expiresAt: s.expiresAt.getTime(),
			isCurrent: s.id === currentSessionId
		}))
	};
}

export async function revokeOwnedSession(
	db: Db,
	userId: string,
	sessionId: string
): Promise<boolean> {
	const deleted = await db
		.delete(session)
		.where(and(eq(session.id, sessionId), eq(session.userId, userId)))
		.returning({ id: session.id });
	return deleted.length > 0;
}

export async function loadAdminUsers(db: Db): Promise<AdminUserRow[]> {
	const now = new Date();
	const [users, accounts, sessions] = await db.batch([
		db
			.select({
				id: user.id,
				name: user.name,
				email: user.email,
				username: user.username,
				role: user.role,
				banned: user.banned,
				banExpires: user.banExpires,
				createdAt: user.createdAt
			})
			.from(user)
			.orderBy(asc(user.createdAt)),
		db.select({ userId: account.userId, providerId: account.providerId }).from(account),
		db.select({ userId: session.userId }).from(session).where(gt(session.expiresAt, now))
	]);

	const providerMap = new Map<string, Set<string>>();
	for (const a of accounts) {
		let set = providerMap.get(a.userId);
		if (!set) {
			set = new Set();
			providerMap.set(a.userId, set);
		}
		set.add(a.providerId);
	}

	const sessionCounts = new Map<string, number>();
	for (const s of sessions) {
		sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);
	}

	const nowMs = now.getTime();
	return users.map((u) => {
		const providers = providerMap.get(u.id);
		const banExpiresMs = u.banExpires ? u.banExpires.getTime() : null;
		const isBanned = Boolean(u.banned) && (banExpiresMs === null || banExpiresMs > nowMs);
		return {
			id: u.id,
			name: u.name,
			email: u.email,
			username: u.username,
			role: u.role === 'admin' ? 'admin' : 'user',
			banned: isBanned,
			banExpires: banExpiresMs,
			hasPassword: providers?.has('credential') ?? false,
			hasGoogle: providers?.has('google') ?? false,
			activeSessions: sessionCounts.get(u.id) ?? 0,
			createdAt: u.createdAt.getTime()
		};
	});
}

export async function isUsernameTaken(
	db: Db,
	username: string,
	excludeUserId?: string
): Promise<boolean> {
	const rows = await db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.username, username.toLowerCase()));
	return rows.some((r) => r.id !== excludeUserId);
}

export type AdminTargetAction = 'ban' | 'demote' | 'delete';
export type AdminGuardError = 'self_action' | 'last_admin';

export function checkAdminTargetAction({
	actorId,
	targetId,
	targetIsAdmin,
	targetIsBanned,
	activeAdminCount,
	action
}: {
	actorId: string;
	targetId: string;
	targetIsAdmin: boolean;
	targetIsBanned: boolean;
	activeAdminCount: number;
	action: AdminTargetAction;
}): AdminGuardError | null {
	if (actorId === targetId) return 'self_action';
	if (
		targetIsAdmin &&
		!targetIsBanned &&
		activeAdminCount <= 1 &&
		(action === 'ban' || action === 'demote' || action === 'delete')
	) {
		return 'last_admin';
	}
	return null;
}
