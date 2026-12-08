import { describe, expect, it, vi } from 'vitest';
import { auth, createAuth, resolveAuthBaseURL } from './auth.ts';

vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://crm.example',
	BETTER_AUTH_SECRET: 'dummy-secret-for-auth-configuration-tests',
	GOOGLE_AUTH_ENABLED: 'true',
	GOOGLE_CLIENT_ID: 'dummy-google-client',
	GOOGLE_CLIENT_SECRET: 'dummy-google-secret',
	ALLOWED_EMAILS: 'operator@example.com, renamed@example.com'
}));

const validateUserInfo = auth.options.user.validateUserInfo;

function validateGoogle(
	action: 'create-user' | 'sign-in' | 'link-account',
	email: string,
	emailVerified: boolean
) {
	return validateUserInfo({
		user: { email, emailVerified },
		source: { action, method: 'oauth', oauth: { providerId: 'google' } }
	});
}

describe('Auth configuration and sign-in policy', () => {
	it('disables automatic linking by email and public credential sign-up', () => {
		expect(auth.options.account.accountLinking.disableImplicitLinking).toBe(true);
		expect(auth.options.emailAndPassword.enabled).toBe(true);
		expect(auth.options.emailAndPassword.disableSignUp).toBe(true);
		expect(auth.options.session.expiresIn).toBe(60 * 60 * 24 * 30);
	});

	it('accepts a verified, allowlisted email for initial Google provisioning', () => {
		expect(validateGoogle('create-user', 'Renamed@Example.com', true)).toBeUndefined();
		expect(auth.options.socialProviders?.google?.overrideUserInfoOnSignIn).toBe(true);
	});

	it('omits Google provider when Google auth is disabled', () => {
		const passwordOnlyAuth = createAuth(null!, { enableGoogle: false });
		expect(passwordOnlyAuth.options.socialProviders).toBeUndefined();
		expect(passwordOnlyAuth.options.emailAndPassword.enabled).toBe(true);
	});

	it('rejects uninvited Google sign-up outside the admin allowlist', () => {
		expect(validateGoogle('create-user', 'elsewhere@example.com', true)).toEqual({
			error: 'not_allowed'
		});
	});

	it('allows verified Google sign-in and account linking for existing admin-created users', () => {
		expect(validateGoogle('sign-in', 'cs1@example.com', true)).toBeUndefined();
		expect(validateGoogle('link-account', 'cs1@example.com', true)).toBeUndefined();
	});

	it('allows dynamic localhost ports locally while locking production to ORIGIN', () => {
		expect(resolveAuthBaseURL('http://localhost:5173')).toEqual({
			allowedHosts: ['localhost:*', '127.0.0.1:*'],
			protocol: 'http',
			fallback: 'http://localhost:5173'
		});
		expect(resolveAuthBaseURL('https://daybook.example.com')).toBe('https://daybook.example.com');
	});

	it('allows admin-initiated user creation and requires verified Google emails', () => {
		expect(
			validateUserInfo({
				user: { email: 'cs1@example.com', emailVerified: false },
				source: { action: 'create-user', method: 'admin' }
			})
		).toBeUndefined();
		expect(validateGoogle('create-user', 'operator@example.com', false)).toEqual({
			error: 'not_allowed'
		});
		expect(validateGoogle('sign-in', 'operator@example.com', false)).toEqual({
			error: 'not_allowed'
		});
	});
});
