import { describe, expect, it } from 'vitest';
import { isPublicRoute } from './public-routes.ts';

describe('isPublicRoute', () => {
	it('allows auth endpoints, login, health, privacy, and terms without a session', () => {
		expect(isPublicRoute('/api/auth/callback/google', null)).toBe(true);
		expect(isPublicRoute('/login', '/login')).toBe(true);
		expect(isPublicRoute('/health', '/health')).toBe(true);
		expect(isPublicRoute('/privacy', '/privacy')).toBe(true);
		expect(isPublicRoute('/terms', '/terms')).toBe(true);
	});

	it('requires a session for app routes and unmatched paths', () => {
		expect(isPublicRoute('/', '/(app)')).toBe(false);
		expect(isPublicRoute('/customers', '/(app)/customers')).toBe(false);
		expect(isPublicRoute('/api/auth', null)).toBe(false);
		expect(isPublicRoute('/unknown', '/(app)/[...rest]')).toBe(false);
	});
});
