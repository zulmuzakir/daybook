import type { RequestEvent } from '@sveltejs/kit';
import * as m from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

export const AUTH_BASE_PATH = '/api/auth';

export async function limitOAuthStart(
	{ request, route, url }: Pick<RequestEvent, 'request' | 'route' | 'url'>,
	limiter: Pick<RateLimit, 'limit'> | undefined
): Promise<Response | undefined> {
	if (
		request.method !== 'POST' ||
		(route.id !== '/login' &&
			url.pathname.replace(/\/+$/, '') !== `${AUTH_BASE_PATH}/sign-in/social`)
	) {
		return;
	}

	const headers = new Headers({
		'Cache-Control': 'no-store',
		'Content-Language': getLocale()
	});
	const ip = request.headers.get('CF-Connecting-IP')?.trim();
	try {
		if (!limiter) throw new Error('OAuth rate limiting binding unavailable');
		const { success } = await limiter.limit({ key: ip ? `ip:${ip}` : 'missing-ip' });
		if (success) return;
	} catch {
		console.error('OAuth rate limiting binding unavailable');
		return new Response(m.login_unavailable(), { status: 503, headers });
	}
	headers.set('Retry-After', '60');
	return new Response(m.login_rate_limited(), { status: 429, headers });
}
