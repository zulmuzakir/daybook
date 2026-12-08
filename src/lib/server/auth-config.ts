/**
 * Google OAuth is opt-in: it stays off unless `GOOGLE_AUTH_ENABLED` is `'true'`
 * and both OAuth credentials are configured.
 */
export function isGoogleAuthEnabled({
	enabled,
	clientId,
	clientSecret
}: {
	enabled: string;
	clientId: string;
	clientSecret: string;
}): boolean {
	return (
		enabled.trim().toLowerCase() === 'true' &&
		clientId.trim().length > 0 &&
		clientSecret.trim().length > 0
	);
}
