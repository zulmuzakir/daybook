import { AUTH_BASE_PATH } from '#lib/server/auth-constants.ts';

const PUBLIC_ROUTE_IDS = new Set(['/login', '/health', '/privacy', '/terms']);

/** Returns whether an unauthenticated request may bypass the login redirect. */
export function isPublicRoute(pathname: string, routeId: string | null): boolean {
	return (
		pathname.startsWith(`${AUTH_BASE_PATH}/`) || (routeId !== null && PUBLIC_ROUTE_IDS.has(routeId))
	);
}
