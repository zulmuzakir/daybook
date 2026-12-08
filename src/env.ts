import { defineEnvVars } from '@sveltejs/kit/env';

const optionalTrimmed = (value: string | undefined) => (value ?? '').trim();

export const variables = defineEnvVars({
	ORIGIN: {
		description: 'The app origin (base URL), e.g. `http://localhost:5173`.'
	},
	BETTER_AUTH_SECRET: {
		description:
			'Secret used to sign tokens. For production use 32 characters generated with high entropy. See [Better Auth installation](https://www.better-auth.com/docs/installation).'
	},
	GOOGLE_AUTH_ENABLED: {
		description: 'Set to `true` to enable Google OAuth sign-in and account linking (default off).',
		schema: optionalTrimmed
	},
	GOOGLE_CLIENT_ID: {
		description:
			'Optional Google OAuth client ID when `GOOGLE_AUTH_ENABLED=true`. See https://www.better-auth.com/docs/authentication/google',
		schema: optionalTrimmed
	},
	GOOGLE_CLIENT_SECRET: {
		description:
			'Optional Google OAuth client secret when `GOOGLE_AUTH_ENABLED=true`. See https://www.better-auth.com/docs/authentication/google',
		schema: optionalTrimmed
	},
	ALLOWED_EMAILS: {
		description:
			'Optional comma-separated bootstrap and recovery admin Google emails (case-insensitive). Normal users are managed in D1 via /admin.',
		schema: optionalTrimmed
	}
});
