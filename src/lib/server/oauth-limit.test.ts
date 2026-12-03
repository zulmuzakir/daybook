import { afterEach, describe, expect, it, vi } from 'vitest';
import { limitOAuthStart } from './oauth-limit.ts';

function event(path: string, routeId: '/login' | null, method = 'POST', ip?: string) {
	const url = new URL(path, 'https://crm.example');
	const headers = new Headers({ 'X-Forwarded-For': '203.0.113.17' });
	if (ip) headers.set('CF-Connecting-IP', ip);
	return { url, route: { id: routeId }, request: new Request(url, { method, headers }) };
}

afterEach(() => vi.restoreAllMocks());

describe('OAuth start limiter', () => {
	it('shares one client IP bucket across the login action and social sign-in endpoint', async () => {
		const limit = vi
			.fn()
			.mockResolvedValueOnce({ success: true })
			.mockResolvedValue({ success: false });
		const ip = '203.0.113.42';
		expect(
			await limitOAuthStart(event('/login?/google', '/login', 'POST', ip), { limit })
		).toBeUndefined();
		const denial = await limitOAuthStart(
			event('/api/auth/sign-in/social/?source=app', null, 'POST', ip),
			{ limit }
		);
		expect(limit.mock.calls).toEqual([[{ key: `ip:${ip}` }], [{ key: `ip:${ip}` }]]);
		expect(denial?.status).toBe(429);
		expect(denial?.headers.get('Retry-After')).toBe('60');
		expect(denial?.headers.get('Cache-Control')).toBe('no-store');
		expect(await denial?.text()).toBeTruthy();
	});

	it('uses one fallback bucket and leaves callbacks and unrelated requests outside the guard', async () => {
		const limit = vi.fn().mockResolvedValue({ success: true });
		for (const request of [event('/login', '/login'), event('/api/auth/sign-in/social', null)]) {
			expect(await limitOAuthStart(request, { limit })).toBeUndefined();
		}
		for (const request of [
			event('/login', '/login', 'GET'),
			event('/api/auth/callback/google', null),
			event('/api/auth/sign-out', null),
			event('/api/auth/sign-in/social', null, 'GET')
		]) {
			expect(await limitOAuthStart(request, { limit })).toBeUndefined();
		}
		expect(limit.mock.calls).toEqual([[{ key: 'missing-ip' }], [{ key: 'missing-ip' }]]);
	});

	it('returns an uncached 503 when the binding is unavailable', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const request = event('/login?/google', '/login');
		const broken = { limit: vi.fn().mockRejectedValue(new Error('binding unavailable')) };
		for (const limiter of [undefined, broken]) {
			const response = await limitOAuthStart(request, limiter);
			expect(response?.status).toBe(503);
			expect(response?.headers.get('Cache-Control')).toBe('no-store');
		}
	});
});
