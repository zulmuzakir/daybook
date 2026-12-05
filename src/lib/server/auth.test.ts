import { describe, expect, it, vi } from 'vitest';
import { auth } from './auth.ts';

vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://crm.example',
	BETTER_AUTH_SECRET: 'dummy-secret-for-auth-configuration-tests',
	GOOGLE_CLIENT_ID: 'dummy-google-client',
	GOOGLE_CLIENT_SECRET: 'dummy-google-secret',
	ALLOWED_EMAILS: 'operator@example.com, renamed@example.com'
}));

const validateUserInfo = auth.options.user.validateUserInfo;

function validateGoogleEmail(email: string, emailVerified: boolean) {
	return validateUserInfo({
		user: { email, emailVerified },
		source: { action: 'sign-in', method: 'oauth', oauth: { providerId: 'google' } }
	});
}

describe('Google sign-in policy', () => {
	it('disables automatic linking by email', () => {
		expect(auth.options.account.accountLinking.disableImplicitLinking).toBe(true);
	});

	it('accepts a verified, allowlisted email and refreshes it on browser sign-in', () => {
		expect(validateGoogleEmail('Renamed@Example.com', true)).toBeUndefined();
		expect(auth.options.socialProviders.google.overrideUserInfoOnSignIn).toBe(true);
	});

	it('rejects a returning user if the current email is outside the allowlist', () => {
		expect(validateGoogleEmail('elsewhere@example.com', true)).toEqual({ error: 'not_allowed' });
	});

	it('requires verification even for an allowlisted email', () => {
		expect(validateGoogleEmail('operator@example.com', false)).toEqual({ error: 'not_allowed' });
	});
});
