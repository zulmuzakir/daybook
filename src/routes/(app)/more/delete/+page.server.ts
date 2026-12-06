import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	activity,
	customer,
	customerOrder,
	followUp,
	messageTemplate,
	product,
	setting
} from '#lib/server/db/crm.schema.ts';
import { user } from '#lib/server/db/auth.schema.ts';
import { runBatch } from '#lib/server/crm/batch.ts';
import { requireCrm } from '#lib/server/crm/scope.ts';
import type { Actions } from './$types';

const CONFIRM = 'DELETE';

export const actions: Actions = {
	/**
	 * Deletes every row this owner can see, then the account itself. Order matters even though the
	 * FKs cascade: `customer_order.product_id` is `no action`, so orders must go before products.
	 * `session` and `account` cascade from `user`, so deleting the user is the last statement.
	 */
	async delete({ locals, request }) {
		const crm = requireCrm(locals);
		const form = await request.formData();
		if (String(form.get('confirm') ?? '').trim() !== CONFIRM) {
			return fail(400, { invalid: true });
		}

		const { ownerId } = crm;
		try {
			await runBatch(crm.db, [
				crm.db.delete(activity).where(eq(activity.ownerId, ownerId)),
				crm.db.delete(followUp).where(eq(followUp.ownerId, ownerId)),
				crm.db.delete(customerOrder).where(eq(customerOrder.ownerId, ownerId)),
				crm.db.delete(customer).where(eq(customer.ownerId, ownerId)),
				crm.db.delete(product).where(eq(product.ownerId, ownerId)),
				crm.db.delete(messageTemplate).where(eq(messageTemplate.ownerId, ownerId)),
				crm.db.delete(setting).where(eq(setting.ownerId, ownerId)),
				crm.db.delete(user).where(eq(user.id, ownerId))
			]);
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
