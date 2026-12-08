import { afterEach, describe, expect, it, vi } from 'vitest';
import { limitAuthStart } from './oauth-limit.ts';

function event(path: string, routeId: '/login' | null, method = 'POST', ip?: string) {
	const url = new URL(path, 'https://crm.example');
	const headers = new Headers({ 'X-Forwarded-For': '203.0.113.17' });
	if (ip) headers.set('CF-Connecting-IP', ip);
	return { url, route: { id: routeId }, request: new Request(url, { method, headers }) };
}

afterEach(() => vi.restoreAllMocks());

describe('Auth start limiter', () => {
	it('shares one client IP bucket across login actions and auth endpoints', async () => {
		const limit = vi
			.fn()
			.mockResolvedValueOnce({ success: true })
			.mockResolvedValueOnce({ success: true })
			.mockResolvedValue({ success: false });
		const ip = '203.0.113.42';
		expect(
			await limitAuthStart(event('/login?/password', '/login', 'POST', ip), { limit })
		).toBeUndefined();
		expect(
			await limitAuthStart(event('/api/auth/sign-in/username', null, 'POST', ip), { limit })
		).toBeUndefined();
		const denial = await limitAuthStart(
			event('/api/auth/sign-in/email/?source=app', null, 'POST', ip),
			{ limit }
		);
		expect(limit.mock.calls).toEqual([
			[{ key: `ip:${ip}` }],
			[{ key: `ip:${ip}` }],
			[{ key: `ip:${ip}` }]
		]);
		expect(denial?.status).toBe(429);
		expect(denial?.headers.get('Retry-After')).toBe('60');
		expect(denial?.headers.get('Cache-Control')).toBe('no-store');
		expect(await denial?.text()).toBeTruthy();
	});

	it('rate-limits social, password-change, and sign-up endpoints while leaving callbacks open', async () => {
		const limit = vi.fn().mockResolvedValue({ success: true });
		for (const request of [
			event('/login', '/login'),
			event('/api/auth/sign-in/social', null),
			event('/api/auth/change-password', null),
			event('/api/auth/set-password', null),
			event('/api/auth/sign-up/email', null)
		]) {
			expect(await limitAuthStart(request, { limit })).toBeUndefined();
		}
		for (const request of [
			event('/login', '/login', 'GET'),
			event('/api/auth/callback/google', null),
			event('/api/auth/sign-out', null),
			event('/api/auth/sign-in/email', null, 'GET')
		]) {
			expect(await limitAuthStart(request, { limit })).toBeUndefined();
		}
		expect(limit).toHaveBeenCalledTimes(5);
	});

	it('returns an uncached 503 when the binding is unavailable', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const request = event('/login?/google', '/login');
		const broken = { limit: vi.fn().mockRejectedValue(new Error('binding unavailable')) };
		for (const limiter of [undefined, broken]) {
			const response = await limitAuthStart(request, limiter);
			expect(response?.status).toBe(503);
			expect(response?.headers.get('Cache-Control')).toBe('no-store');
		}
	});
});
