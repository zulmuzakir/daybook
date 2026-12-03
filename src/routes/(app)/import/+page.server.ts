import { fail } from '@sveltejs/kit';
import * as v from 'valibot';
import { todayIso } from '#lib/domain/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import { getImportSnapshot, importCustomers, importRowsSchema } from '#lib/server/crm/import.ts';
import type { Actions, PageServerLoad } from './$types';
import { requireCrm } from '#lib/server/crm/scope.ts';

export const load = (async ({ locals }) => {
	const crm = requireCrm(locals);

	return {
		...(await getImportSnapshot(crm)),
		title: m.import_title()
	};
}) satisfies PageServerLoad;

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const crm = requireCrm(locals);
		const form = await request.formData();
		const raw = form.get('rows');
		if (typeof raw !== 'string') return fail(400, { invalid: true });

		let json: unknown;
		try {
			json = JSON.parse(raw);
		} catch {
			return fail(400, { invalid: true });
		}

		const parsed = v.safeParse(importRowsSchema, json);
		if (!parsed.success) return fail(400, { invalid: true });

		const result = await importCustomers(crm, parsed.output, todayIso());
		if (result.kind === 'invalid_dates') return fail(400, { dateErrors: result.dateErrors });
		if (result.kind === 'review')
			return fail(409, { changedLines: result.changedLines, snapshot: result.snapshot });
		if (result.imported === 0) return fail(400, { empty: true });
		const count = (k: string) => {
			const n = Number(form.get(k));
			return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : 0;
		};
		return {
			ok: true as const,
			imported: result.imported,
			skippedExisting: result.skippedExisting + count('skippedExisting'),
			skippedInvalid: result.skippedInvalid + count('skippedInvalid')
		};
	}
};
