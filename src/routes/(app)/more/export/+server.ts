import { requireCrm } from '#lib/server/crm/scope.ts';
import { exportAccount } from '#lib/server/crm/account.ts';
import type { RequestHandler } from './$types';

/** Full account export as a JSON download. Signed-in only, via the hook. */
export const GET: RequestHandler = async ({ locals, setHeaders }) => {
	const crm = requireCrm(locals);
	const data = await exportAccount(crm);
	const filename = `daybook-${new Date().toISOString().slice(0, 10)}.json`;
	setHeaders({
		'Cache-Control': 'no-store',
		'Content-Disposition': `attachment; filename="${filename}"`
	});
	return new Response(JSON.stringify(data, null, 2), {
		headers: { 'Content-Type': 'application/json; charset=utf-8' }
	});
};
