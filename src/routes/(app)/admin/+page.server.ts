import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import {
	checkAdminTargetAction,
	deleteUserAndCrmData,
	isUsernameTaken,
	loadAdminUsers,
	requireAdmin
} from '#lib/server/account-admin.ts';
import {
	PASSWORD_REDACT_FIELDS,
	adminCreateUserSchema,
	adminResetPasswordSchema,
	adminUpdateUserSchema,
	adminUserIdSchema
} from '#lib/server/auth-schemas.ts';
import { parseForm } from '#lib/server/crm/form.ts';
import { user as userTable } from '#lib/server/db/auth.schema.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = requireAdmin(locals);
	const users = await loadAdminUsers(locals.db);
	return {
		title: m.admin_title(),
		currentUserId: actor.id,
		users
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminCreateUserSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		if (!parsed.ok) {
			return fail(400, { action: 'create' as const, errors: parsed.errors, values: parsed.values });
		}

		const { name, email, username, password, role } = parsed.data;
		const [existingEmail, usernameTaken] = await Promise.all([
			locals.db.select({ id: userTable.id }).from(userTable).where(eq(userTable.email, email)),
			isUsernameTaken(locals.db, username)
		]);
		const errors: Record<string, string> = {};
		if (existingEmail.length > 0) errors.email = 'duplicate';
		if (usernameTaken) errors.username = 'duplicate';
		if (Object.keys(errors).length > 0) {
			return fail(400, {
				action: 'create' as const,
				errors,
				values: { name, email, username, role }
			});
		}

		try {
			await locals.auth.api.createUser({
				body: {
					name,
					email,
					password,
					role,
					data: { username }
				},
				headers: request.headers
			});
		} catch (err) {
			if (isAPIError(err)) {
				const msg = err.message.toLowerCase();
				const field = msg.includes('username') ? 'username' : 'email';
				return fail(400, {
					action: 'create' as const,
					errors: { [field]: 'duplicate' },
					values: { name, email, username, role }
				});
			}
			throw err;
		}

		return redirect(303, '/admin?toast=user_created');
	},

	update: async ({ locals, request }) => {
		const actor = requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminUpdateUserSchema);
		if (!parsed.ok) {
			return fail(400, {
				action: 'update' as const,
				userId: parsed.values.userId,
				errors: parsed.errors,
				values: parsed.values
			});
		}

		const { userId, name, username, role } = parsed.data;
		const users = await loadAdminUsers(locals.db);
		const target = users.find((u) => u.id === userId);
		if (!target) {
			return fail(404, { action: 'update' as const, userId, failed: true });
		}

		if (role === 'user' && target.role === 'admin') {
			const activeAdminCount = users.filter((u) => u.role === 'admin' && !u.banned).length;
			const guard = checkAdminTargetAction({
				actorId: actor.id,
				targetId: target.id,
				targetIsAdmin: true,
				targetIsBanned: target.banned,
				activeAdminCount,
				action: 'demote'
			});
			if (guard) {
				return fail(400, {
					action: 'update' as const,
					userId,
					guardError: guard,
					values: { name, username: username ?? '', role }
				});
			}
		}

		const usernameChanged = username !== target.username;
		if (
			usernameChanged &&
			username !== null &&
			(await isUsernameTaken(locals.db, username, userId))
		) {
			return fail(400, {
				action: 'update' as const,
				userId,
				errors: { username: 'duplicate' },
				values: { name, username, role }
			});
		}

		const data: Record<string, unknown> = { name };
		if (usernameChanged) data.username = username;
		if (role !== target.role) data.role = role;

		try {
			await locals.auth.api.adminUpdateUser({
				body: { userId, data },
				headers: request.headers
			});
		} catch (err) {
			if (isAPIError(err)) {
				return fail(400, {
					action: 'update' as const,
					userId,
					errors: { username: 'duplicate' },
					values: { name, username: username ?? '', role }
				});
			}
			throw err;
		}

		return redirect(303, '/admin?toast=user_updated');
	},

	resetPassword: async ({ locals, request }) => {
		const actor = requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminResetPasswordSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		if (!parsed.ok) {
			return fail(400, {
				action: 'resetPassword' as const,
				userId: parsed.values.userId,
				errors: parsed.errors
			});
		}

		const { userId, newPassword, revokeOthers } = parsed.data;
		await locals.auth.api.setUserPassword({
			body: { userId, newPassword },
			headers: request.headers
		});
		if (revokeOthers) {
			if (userId === actor.id) {
				await locals.auth.api.revokeOtherSessions({ headers: request.headers });
			} else {
				await locals.auth.api.revokeUserSessions({ body: { userId }, headers: request.headers });
			}
		}

		return redirect(303, '/admin?toast=user_password_reset');
	},

	ban: async ({ locals, request }) => {
		const actor = requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminUserIdSchema);
		if (!parsed.ok) return fail(400, { action: 'ban' as const });

		const users = await loadAdminUsers(locals.db);
		const target = users.find((u) => u.id === parsed.data.userId);
		if (!target) return fail(404, { action: 'ban' as const });

		const activeAdminCount = users.filter((u) => u.role === 'admin' && !u.banned).length;
		const guard = checkAdminTargetAction({
			actorId: actor.id,
			targetId: target.id,
			targetIsAdmin: target.role === 'admin',
			targetIsBanned: target.banned,
			activeAdminCount,
			action: 'ban'
		});
		if (guard) return fail(400, { action: 'ban' as const, guardError: guard });

		await locals.auth.api.banUser({
			body: { userId: target.id },
			headers: request.headers
		});
		return redirect(303, '/admin?toast=user_banned');
	},

	unban: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminUserIdSchema);
		if (!parsed.ok) return fail(400, { action: 'unban' as const });

		await locals.auth.api.unbanUser({
			body: { userId: parsed.data.userId },
			headers: request.headers
		});
		return redirect(303, '/admin?toast=user_unbanned');
	},

	revokeSessions: async ({ locals, request }) => {
		const actor = requireAdmin(locals);
		const parsed = parseForm(await request.formData(), adminUserIdSchema);
		if (!parsed.ok) return fail(400, { action: 'revokeSessions' as const });

		if (parsed.data.userId === actor.id) {
			await locals.auth.api.revokeOtherSessions({ headers: request.headers });
		} else {
			await locals.auth.api.revokeUserSessions({
				body: { userId: parsed.data.userId },
				headers: request.headers
			});
		}
		return redirect(303, '/admin?toast=user_sessions_revoked');
	},

	delete: async ({ locals, request }) => {
		const actor = requireAdmin(locals);
		const formData = await request.formData();
		if (String(formData.get('confirm') ?? '').trim() !== 'DELETE') {
			return fail(400, { action: 'delete' as const, invalid: true });
		}
		const parsed = parseForm(formData, adminUserIdSchema);
		if (!parsed.ok) return fail(400, { action: 'delete' as const, invalid: true });

		const users = await loadAdminUsers(locals.db);
		const target = users.find((u) => u.id === parsed.data.userId);
		if (!target) return fail(404, { action: 'delete' as const });

		const activeAdminCount = users.filter((u) => u.role === 'admin' && !u.banned).length;
		const guard = checkAdminTargetAction({
			actorId: actor.id,
			targetId: target.id,
			targetIsAdmin: target.role === 'admin',
			targetIsBanned: target.banned,
			activeAdminCount,
			action: 'delete'
		});
		if (guard) return fail(400, { action: 'delete' as const, guardError: guard });

		await deleteUserAndCrmData(locals.db, target.id);
		return redirect(303, '/admin?toast=user_deleted');
	}
};
