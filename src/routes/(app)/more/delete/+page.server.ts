import { fail, redirect } from '@sveltejs/kit';
import { deleteUserAndCrmData } from '#lib/server/account-admin.ts';
import { requireCrm } from '#lib/server/crm/scope.ts';
import type { Actions } from './$types';

const CONFIRM = 'DELETE';

export const actions: Actions = {
	async delete({ locals, request }) {
		const crm = requireCrm(locals);
		const form = await request.formData();
		if (String(form.get('confirm') ?? '').trim() !== CONFIRM) {
			return fail(400, { invalid: true });
		}

		const { ownerId } = crm;
		try {
			await deleteUserAndCrmData(crm.db, ownerId);
		} catch (error) {
			console.error(
				JSON.stringify({
					event: 'account_delete_failed',
					ownerId,
					message: error instanceof Error ? error.message : String(error)
				})
			);
			return fail(500, { failed: true });
		}

		redirect(303, '/login');
	}
};
