import {
	ORIGIN,
	BETTER_AUTH_SECRET,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ALLOWED_EMAILS
} from '$app/env/private';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { isAllowedEmail, parseAllowedEmails } from '#lib/server/allowed-emails.ts';
import { AUTH_BASE_PATH } from '#lib/server/oauth-limit.ts';
import type { Db } from '#lib/server/db/index.ts';

const allowed = parseAllowedEmails(ALLOWED_EMAILS);

export const createAuth = (db: Db) =>
	betterAuth({
		baseURL: ORIGIN,
		basePath: AUTH_BASE_PATH,
		secret: BETTER_AUTH_SECRET,
		database: drizzleAdapter(db, { provider: 'sqlite' }),
		// createAuth runs per request; skip the per-instance schema introspection (migrations own the schema)
		advanced: { database: { validateSchema: false } },
		// Protected requests must check the live session in D1: the cookie cache is deliberately off, so
		// the allowlist is re-evaluated against `user.email` on every request.
		session: {
			expiresIn: 60 * 60 * 24 * 7,
			updateAge: 60 * 60 * 24,
			cookieCache: { enabled: false }
		},
		account: { accountLinking: { disableImplicitLinking: true } },
		user: {
			validateUserInfo: ({ user, source }) => {
				if (
					source.oauth?.providerId !== 'google' ||
					user.emailVerified !== true ||
					!isAllowedEmail(user.email, allowed)
				) {
					return { error: 'not_allowed' };
				}
			}
		},
		socialProviders: {
			google: {
				clientId: GOOGLE_CLIENT_ID,
				clientSecret: GOOGLE_CLIENT_SECRET,
				prompt: 'select_account',
				// Keep the per-request allowlist check in sync after an approved email change.
				overrideUserInfoOnSignIn: true
			}
		},
		databaseHooks: {
			user: {
				create: {
					before: async (user) => {
						if (!isAllowedEmail(user.email, allowed))
							throw new APIError('FORBIDDEN', { message: 'Email not allowed' });
					}
				}
			}
		},
		plugins: [sveltekitCookies(getRequestEvent)] // must stay last
	});

export type Auth = ReturnType<typeof createAuth>;

/** Used ONLY by the `auth` CLI (`pnpm auth:schema`). At runtime use `event.locals.auth`. */
export const auth = createAuth(null!);
