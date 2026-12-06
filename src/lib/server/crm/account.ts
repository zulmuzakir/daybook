import { desc, eq } from 'drizzle-orm';
import {
	activity,
	customer,
	customerOrder,
	followUp,
	messageTemplate,
	product,
	setting
} from '#lib/server/db/crm.schema.ts';
import type { CrmScope } from './scope.ts';

/**
 * Everything the signed-in owner can see, in one pass. Every query is owner-scoped, so the export
 * cannot leak another account's rows even if a filter is forgotten later: `owned()` is not used here
 * because each table is read in full for that owner.
 */
export async function exportAccount(crm: CrmScope): Promise<Record<string, unknown>> {
	const [customers, orders, followUps, activities, products, templates, settings] =
		await crm.db.batch([
			crm.db
				.select()
				.from(customer)
				.where(eq(customer.ownerId, crm.ownerId))
				.orderBy(customer.createdAt),
			crm.db
				.select()
				.from(customerOrder)
				.where(eq(customerOrder.ownerId, crm.ownerId))
				.orderBy(customerOrder.orderDate, customerOrder.createdAt),
			crm.db
				.select()
				.from(followUp)
				.where(eq(followUp.ownerId, crm.ownerId))
				.orderBy(followUp.dueDate),
			crm.db
				.select()
				.from(activity)
				.where(eq(activity.ownerId, crm.ownerId))
				.orderBy(desc(activity.createdAt)),
			crm.db.select().from(product).where(eq(product.ownerId, crm.ownerId)).orderBy(product.name),
			crm.db.select().from(messageTemplate).where(eq(messageTemplate.ownerId, crm.ownerId)),
			crm.db.select().from(setting).where(eq(setting.ownerId, crm.ownerId))
		]);

	return {
		exportedAt: new Date().toISOString(),
		ownerId: crm.ownerId,
		settings: settings.at(0) ?? null,
		products,
		messageTemplates: templates,
		customers,
		orders,
		followUps,
		activities
	};
}
