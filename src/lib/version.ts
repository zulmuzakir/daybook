/**
 * Formats the deterministic build version passed to SvelteKit (`version.name`).
 * Combines the semantic version from `package.json` with a 7-char git SHA when available.
 */
export function formatAppVersion(packageVersion: string, commitSha?: string | null): string {
	const base = packageVersion.trim() || '0.0.0';
	const sha = commitSha?.trim().slice(0, 7);
	return sha ? `${base}+${sha}` : base;
}
