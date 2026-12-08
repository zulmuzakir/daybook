import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { googleAuthEnabled } from '#lib/server/auth.ts';
import { PASSWORD_REDACT_FIELDS, loginSchema } from '#lib/server/auth-schemas.ts';
import { parseForm } from '#lib/server/crm/form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) return redirect(302, '/');
	return { googleEnabled: googleAuthEnabled };
};

export const actions: Actions = {
	password: async ({ locals, request }) => {
		const parsed = parseForm(await request.formData(), loginSchema, {
			redact: PASSWORD_REDACT_FIELDS
		});
		if (!parsed.ok) {
			return fail(400, {
				action: 'password' as const,
				errors: parsed.errors,
				values: parsed.values
			});
		}

		const { identifier, password } = parsed.data;
		try {
			if (identifier.includes('@')) {
				await locals.auth.api.signInEmail({
					body: { email: identifier.toLowerCase(), password },
					headers: request.headers
				});
			} else {
				await locals.auth.api.signInUsername({
					body: { username: identifier.toLowerCase(), password },
					headers: request.headers
				});
			}
		} catch (err) {
			if (isAPIError(err) && err.body?.code === 'BANNED_USER') {
				return fail(403, {
					action: 'password' as const,
					banned: true,
					values: { identifier }
				});
			}
			return fail(400, {
				action: 'password' as const,
				invalidCredentials: true,
				values: { identifier }
			});
		}

		return redirect(303, '/');
	},

	google: async ({ locals, request }) => {
		if (!googleAuthEnabled) {
			return fail(403, { action: 'google' as const, failed: true });
		}
		const result = await locals.auth.api.signInSocial({
			body: { provider: 'google', callbackURL: '/', errorCallbackURL: '/login' },
			headers: request.headers
		});
		if (result.url) return redirect(302, result.url, { external: ['https://accounts.google.com'] });
		return fail(500, { action: 'google' as const, failed: true });
	}
};
