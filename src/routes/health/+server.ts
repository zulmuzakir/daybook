import { json } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';

/**
 * Liveness/readiness probe for uptime monitoring. Public (see `isPublic` in hooks.server.ts), so it
 * must not touch any owner data: a bare `select 1` proves the D1 binding answers.
 */
export const GET: RequestHandler = async ({ locals, setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store' });
	try {
		await locals.db.get(sql`select 1`);
		return json({ ok: true });
	} catch {
		return json({ ok: false }, { status: 503 });
	}
};
