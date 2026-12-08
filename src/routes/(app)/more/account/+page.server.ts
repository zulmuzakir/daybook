import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { googleAuthEnabled } from '#lib/server/auth.ts';
import {
	isUsernameTaken,
	loadAccountSecurity,
	revokeOwnedSession
} from '#lib/server/account-admin.ts';
import {
	PASSWORD_REDACT_FIELDS,
	changePasswordSchema,
	sessionIdSchema,
	setPasswordSchema,
	usernameSchema
} from '#lib/server/auth-schemas.ts';
import { parseForm } from '#lib/server/crm/form.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const u = locals.user!;
	const s = locals.session!;
	const security = await loadAccountSecurity(locals.db, u.id, s.id);
	return {
		title: m.account_title(),
		googleEnabled: googleAuthEnabled,
		accountUser: {
			name: u.name,
			email: u.email,
			username: u.username ?? null
		},
		...security
	};
};

export const actions: Actions = {
	username: async ({ locals, request }) => {
		const parsed = parseForm(await request.formData(), usernameSchema);
		if (!parsed.ok) {
			return fail(400, {
				action: 'username' as const,
				errors: parsed.errors,
				values: parsed.values
			});
		}

		const nextUsername = parsed.data.username;
		if (await isUsernameTaken(locals.db, nextUsername, locals.user!.id)) {
			return fail(400, {
				action: 'username' as const,
				errors: { username: 'duplicate' },
				values: { username: nextUsername }
			});
		}

		try {
			await locals.auth.api.updateUser({
				body: { username: nextUsername },
				headers: request.headers
			});
		} catch (err) {
			if (isAPIError(err)) {
				return fail(400, {
					action: 'username' as const,
					errors: { username: 'duplicate' },
					values: { username: nextUsername }
				});
			}
			throw err;
		}

		return redirect(303, '/more/account?toast=username_saved');
	},

	setPassword: async ({ locals, request }) => {
		const parsed = parseForm(await request.formData(), setPasswordSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		if (!parsed.ok) {
			return fail(400, { action: 'setPassword' as const, errors: parsed.errors });
		}

		try {
			await locals.auth.api.setPassword({
				body: { newPassword: parsed.data.newPassword },
				headers: request.headers
			});
		} catch (err) {
			if (isAPIError(err)) {
				return fail(400, { action: 'setPassword' as const, failed: true });
			}
			throw err;
		}

		return redirect(303, '/more/account?toast=password_saved');
	},

	changePassword: async ({ locals, request }) => {
		const parsed = parseForm(await request.formData(), changePasswordSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		if (!parsed.ok) {
			return fail(400, { action: 'changePassword' as const, errors: parsed.errors });
		}

		try {
			await locals.auth.api.changePassword({
				body: {
					currentPassword: parsed.data.currentPassword,
					newPassword: parsed.data.newPassword,
					revokeOtherSessions: parsed.data.revokeOthers
				},
				headers: request.headers
			});
		} catch (err) {
			if (isAPIError(err)) {
				return fail(400, {
					action: 'changePassword' as const,
					errors: { currentPassword: 'wrong_password' }
				});
			}
			throw err;
		}

		return redirect(303, '/more/account?toast=password_saved');
	},

	linkGoogle: async ({ locals, request }) => {
		if (!googleAuthEnabled) {
			return fail(403, { action: 'linkGoogle' as const, failed: true });
		}
		const result = await locals.auth.api.linkSocialAccount({
			body: {
				provider: 'google',
				callbackURL: '/more/account?toast=google_linked',
				errorCallbackURL: '/more/account'
			},
			headers: request.headers
		});
		if ('url' in result && result.url) {
			return redirect(302, result.url, { external: ['https://accounts.google.com'] });
		}
		return fail(500, { action: 'linkGoogle' as const, failed: true });
	},

	revokeSession: async ({ locals, request }) => {
		const parsed = parseForm(await request.formData(), sessionIdSchema);
		if (!parsed.ok) return fail(400, { action: 'revokeSession' as const });

		if (parsed.data.sessionId === locals.session!.id) {
			await locals.auth.api.signOut({ headers: request.headers });
			return redirect(303, '/login');
		}

		await revokeOwnedSession(locals.db, locals.user!.id, parsed.data.sessionId);
		return redirect(303, '/more/account?toast=session_revoked');
	},

	revokeOthers: async ({ locals, request }) => {
		await locals.auth.api.revokeOtherSessions({ headers: request.headers });
		return redirect(303, '/more/account?toast=sessions_revoked');
	}
};
