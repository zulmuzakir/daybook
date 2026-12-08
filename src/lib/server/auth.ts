import {
	ORIGIN,
	BETTER_AUTH_SECRET,
	GOOGLE_AUTH_ENABLED,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	ALLOWED_EMAILS
} from '$app/env/private';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, username } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { isAllowedEmail, parseAllowedEmails } from '#lib/server/allowed-emails.ts';
import { isGoogleAuthEnabled } from '#lib/server/auth-config.ts';
import { AUTH_BASE_PATH, USERNAME_PATTERN } from '#lib/server/auth-constants.ts';
import { hashPassword, verifyPassword } from '#lib/server/password.ts';
import type { Db } from '#lib/server/db/index.ts';

const allowed = parseAllowedEmails(ALLOWED_EMAILS);
export const googleAuthEnabled = isGoogleAuthEnabled({
	enabled: GOOGLE_AUTH_ENABLED,
	clientId: GOOGLE_CLIENT_ID,
	clientSecret: GOOGLE_CLIENT_SECRET
});

export function resolveAuthBaseURL(origin: string) {
	try {
		const host = new URL(origin).hostname;
		if (host === 'localhost' || host === '127.0.0.1') {
			return {
				allowedHosts: ['localhost:*', '127.0.0.1:*'],
				protocol: 'http' as const,
				fallback: origin
			};
		}
	} catch {
		// Let Better Auth validate malformed ORIGIN strings directly.
	}
	return origin;
}

export const createAuth = (db: Db, { enableGoogle = googleAuthEnabled } = {}) =>
	betterAuth({
		baseURL: resolveAuthBaseURL(ORIGIN),
		basePath: AUTH_BASE_PATH,
		secret: BETTER_AUTH_SECRET,
		database: drizzleAdapter(db, { provider: 'sqlite' }),
		// createAuth runs per request; skip the per-instance schema introspection (migrations own the schema)
		advanced: { database: { validateSchema: false } },
		// Protected requests must check the live session in D1: the cookie cache is deliberately off, so
		// banned status and revoked sessions take effect on the very next request.
		session: {
			expiresIn: 60 * 60 * 24 * 30,
			updateAge: 60 * 60 * 24,
			cookieCache: { enabled: false }
		},
		emailAndPassword: {
			enabled: true,
			disableSignUp: true,
			minPasswordLength: 8,
			maxPasswordLength: 128,
			password: {
				hash: hashPassword,
				verify: verifyPassword
			}
		},
		account: { accountLinking: { disableImplicitLinking: true } },
		user: {
			validateUserInfo: ({ user, source }) => {
				if (source.method === 'admin') return;
				if (
					source.method !== 'oauth' ||
					source.oauth?.providerId !== 'google' ||
					user.emailVerified !== true
				) {
					return { error: 'not_allowed' };
				}
				if (source.action === 'create-user' && !isAllowedEmail(user.email, allowed)) {
					return { error: 'not_allowed' };
				}
			}
		},
		...(enableGoogle
			? {
					socialProviders: {
						google: {
							clientId: GOOGLE_CLIENT_ID,
							clientSecret: GOOGLE_CLIENT_SECRET,
							prompt: 'select_account',
							// Keep Google profile info synced when signing in via OAuth.
							overrideUserInfoOnSignIn: true
						}
					}
				}
			: {}),
		databaseHooks: {
			user: {
				create: {
					before: async (user, ctx) => {
						const bootstrapAdmin = isAllowedEmail(user.email, allowed);
						if (ctx?.path !== '/admin/create-user' && !bootstrapAdmin) {
							throw new APIError('FORBIDDEN', { message: 'Email not allowed' });
						}
						if (bootstrapAdmin) {
							return { data: { role: 'admin' } };
						}
					}
				}
			}
		},
		plugins: [
			username({
				displayUsername: false,
				minUsernameLength: 3,
				maxUsernameLength: 30,
				usernameValidator: (value) => USERNAME_PATTERN.test(value)
			}),
			admin({ defaultRole: 'user' }),
			sveltekitCookies(getRequestEvent) // must stay last
		]
	});

export type Auth = ReturnType<typeof createAuth>;
export type AuthUser = Auth['$Infer']['Session']['user'];
export type AuthSession = Auth['$Infer']['Session']['session'];

/** Used ONLY by the `auth` CLI (`pnpm auth:schema`). At runtime use `event.locals.auth`. */
export const auth = createAuth(null!);
