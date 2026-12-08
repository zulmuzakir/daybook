import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { type Handle, type HandleServerError, sequence } from '@sveltejs/kit/hooks';
import { building, dev, version } from '$app/env';
import { env } from 'cloudflare:workers';
import { createAuth, type AuthUser } from '#lib/server/auth.ts';
import { limitAuthStart } from '#lib/server/oauth-limit.ts';
import { isPublicRoute } from '#lib/server/public-routes.ts';
import { getDb } from '#lib/server/db/index.ts';
import { user as userTable } from '#lib/server/db/auth.schema.ts';
import { instrumentD1, newDbStats, serverTiming } from '#lib/server/db/timing.ts';
import { isAllowedEmail, parseAllowedEmails } from '#lib/server/allowed-emails.ts';
import { ALLOWED_EMAILS } from '$app/env/private';
import { eq } from 'drizzle-orm';
import { svelteKitHandler } from 'better-auth/svelte-kit';

const allowed = parseAllowedEmails(ALLOWED_EMAILS);

function isUserActive(u: AuthUser): boolean {
	if (!u.banned) return true;
	return u.banExpires != null && new Date(u.banExpires).getTime() < Date.now();
}

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

/** Adds a header, copying the response first when its headers are immutable. */
function withHeader(response: Response, name: string, value: string): Response {
	return withHeaders(response, { [name]: value });
}

/** Adds several headers, copying the response only once when its headers are immutable. */
function withHeaders(response: Response, headers: Record<string, string>): Response {
	try {
		apply(headers, response.headers);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		apply(headers, copy.headers);
		return copy;
	}
}

function apply(headers: Record<string, string>, target: Headers): void {
	for (const [name, value] of Object.entries(headers)) target.set(name, value);
}

/**
 * Applied to every response, including the redirect to `/login`. CSP is not set here: SvelteKit adds
 * it per page (see `csp` in vite.config.ts), because it must carry a nonce or hash.
 * HSTS is skipped in dev so `http://localhost` is never pinned to https by the browser.
 */
const SECURITY_HEADERS: Record<string, string> = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Frame-Options': 'DENY',
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
	...(dev ? {} : { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' })
};

const handleAuth: Handle = async ({ event, resolve }) => {
	const started = performance.now();
	// Server-Timing reports the D1 round trips each request makes (DevTools → Network → Timing).
	const stats = newDbStats();
	const spans: { name: string; ms: number; desc?: string }[] = [];
	const timed = (response: Response) => {
		spans.push(
			{ name: 'db', ms: stats.ms, desc: `${stats.trips} trips` },
			{ name: 'total', ms: performance.now() - started }
		);
		return withHeaders(
			withHeader(response, 'Server-Timing', serverTiming(spans)),
			SECURITY_HEADERS
		);
	};

	const limited = await limitAuthStart(event, env.OAUTH_START_LIMITER);
	if (limited) return timed(limited);

	const d1 = env.DB;
	if (!d1) throw new Error('D1 binding "DB" not found - check d1_databases in wrangler.jsonc');
	event.locals.db = getDb(instrumentD1(d1, stats));
	let mark = performance.now();
	event.locals.auth = createAuth(event.locals.db);
	spans.push({ name: 'auth-init', ms: performance.now() - mark });

	mark = performance.now();
	const tripsBefore = stats.trips;
	const found = await event.locals.auth.api.getSession({ headers: event.request.headers });
	spans.push({
		name: 'session',
		ms: performance.now() - mark,
		desc: `${stats.trips - tripsBefore} trips`
	});
	const session = found && isUserActive(found.user) ? found : null;
	if (session) {
		if (isAllowedEmail(session.user.email, allowed) && session.user.role !== 'admin') {
			await event.locals.db
				.update(userTable)
				.set({ role: 'admin' })
				.where(eq(userTable.id, session.user.id));
			session.user.role = 'admin';
		}
		event.locals.session = session.session;
		event.locals.user = session.user;
		event.locals.crm = { db: event.locals.db, ownerId: session.user.id };
	}

	const isPublic = isPublicRoute(event.url.pathname, event.route.id);
	if (!session && !isPublic) {
		// Banned users with a remaining session cookie get told why instead of a silent bounce.
		const location = found ? '/login?error=banned' : '/login';
		return timed(new Response(null, { status: 303, headers: { location } }));
	}

	const response = await svelteKitHandler({ event, resolve, auth: event.locals.auth, building });
	const route = event.route.id;
	return timed(
		session && (route === '/(app)' || route?.startsWith('/(app)/'))
			? withHeader(response, 'Cache-Control', 'private, no-store')
			: response
	);
};

export const handle: Handle = sequence(handleParaglide, handleAuth);

/**
 * One structured line per failure, so Workers Logs can be queried by route and user. Errors thrown
 * with `error(4xx)` are expected control flow and are skipped; only 5xx and unknown errors are logged.
 * Never throws: a failing logger must not turn a page error into a crash.
 */
export const handleError: HandleServerError = ({ error, kind, event }) => {
	try {
		const status = kind === 'unknown' ? 500 : (error as { status?: number } | undefined)?.status;
		if (status !== undefined && status < 500) return;

		const failure = error as { name?: string; message?: string; stack?: string } | undefined;
		console.error(
			JSON.stringify({
				event: 'request_error',
				kind,
				status: status ?? 500,
				version,
				workerVersionId: env.CF_VERSION_METADATA?.id || null,
				method: event.request.method,
				route: event.route.id,
				userId: event.locals.user?.id ?? null,
				name: failure?.name ?? kind,
				message: failure?.message ?? String(error),
				stack: failure?.stack
			})
		);
	} catch {
		// Logging must never mask the original error.
	}
};
