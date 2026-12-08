import type { RequestEvent } from '@sveltejs/kit';
import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { AUTH_BASE_PATH } from '#lib/server/auth-constants.ts';

export { AUTH_BASE_PATH };

const LIMITED_AUTH_PATHS = new Set([
	`${AUTH_BASE_PATH}/sign-in/social`,
	`${AUTH_BASE_PATH}/sign-in/email`,
	`${AUTH_BASE_PATH}/sign-in/username`,
	`${AUTH_BASE_PATH}/change-password`,
	`${AUTH_BASE_PATH}/set-password`
]);

function isLimitedAuthRequest({
	request,
	route,
	url
}: Pick<RequestEvent, 'request' | 'route' | 'url'>): boolean {
	if (request.method !== 'POST') return false;
	if (route.id === '/login') return true;
	const pathname = url.pathname.replace(/\/+$/, '');
	return LIMITED_AUTH_PATHS.has(pathname) || pathname.startsWith(`${AUTH_BASE_PATH}/sign-up/`);
}

export async function limitAuthStart(
	event: Pick<RequestEvent, 'request' | 'route' | 'url'>,
	limiter: Pick<RateLimit, 'limit'> | undefined
): Promise<Response | undefined> {
	if (!isLimitedAuthRequest(event)) {
		return;
	}

	const headers = new Headers({
		'Cache-Control': 'no-store',
		'Content-Language': getLocale()
	});
	const ip = event.request.headers.get('CF-Connecting-IP')?.trim();
	try {
		if (!limiter) throw new Error('Auth rate limiting binding unavailable');
		const { success } = await limiter.limit({ key: ip ? `ip:${ip}` : 'missing-ip' });
		if (success) return;
	} catch {
		console.error('Auth rate limiting binding unavailable');
		return new Response(m.login_unavailable(), { status: 503, headers });
	}
	headers.set('Retry-After', '60');
	return new Response(m.login_rate_limited(), { status: 429, headers });
}
