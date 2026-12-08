import * as v from 'valibot';
import { owned, type CrmScope } from './scope.ts';
import { activity, customer, customerOrder, followUp, product } from '#lib/server/db/schema.ts';
import { maxOrderDate, todayIso } from '#lib/domain/dates.ts';
import { normalizePhone } from '#lib/domain/phone.ts';
import {
	createImportPlanner,
	IMPORT_LIMITS,
	IMPORT_MAX_ROWS,
	importOrderDateIssue,
	importReviewKey,
	type ImportDateIssue,
	type ImportReview,
	type ImportSnapshot
} from '#lib/domain/import-sheet.ts';
import { hasUniqueConstraintError, runBatch, type Stmt } from './batch.ts';
import { rulesQuery, toRules } from './settings.ts';

const nullableText = (max: number) => v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(max)));
const nullableInt = (max: number) =>
	v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(max)));

export const importRowsSchema = v.pipe(
	v.array(
		v.object({
			line: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1048576)),
			name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(IMPORT_LIMITS.name)),
			phone: v.string(),
			productName: nullableText(IMPORT_LIMITS.productName),
			qty: nullableInt(IMPORT_LIMITS.qty),
			dosePerDay: nullableInt(IMPORT_LIMITS.dosePerDay),
			// Report date errors by spreadsheet line, including invalid cell types.
			lastOrderDate: v.unknown(),
			lastAction: nullableText(IMPORT_LIMITS.lastAction),
			notes: nullableText(IMPORT_LIMITS.notes),
			reviewed: v.pipe(v.string(), v.maxLength(4096))
		})
	),
	v.maxLength(IMPORT_MAX_ROWS)
);
type ImportRowInput = v.InferOutput<typeof importRowsSchema>[number];

const customerPhonesQuery = (crm: CrmScope) =>
	crm.db.select({ phone: customer.phone }).from(customer).where(owned(crm, customer.ownerId));

const importProductsQuery = (crm: CrmScope) =>
	crm.db
		.select({
			id: product.id,
			name: product.name,
			servingsPerUnit: product.servingsPerUnit,
			active: product.active
		})
		.from(product)
		.where(owned(crm, product.ownerId))
		.orderBy(product.createdAt, product.name, product.id);

export async function getImportSnapshot(
	crm: CrmScope,
	today = todayIso()
): Promise<ImportSnapshot> {
	const [ruleRows, products, phoneRows] = await crm.db.batch([
		rulesQuery(crm),
		importProductsQuery(crm),
		customerPhonesQuery(crm)
	]);
	return {
		today,
		rules: toRules(ruleRows),
		products,
		existingPhones: phoneRows.map((r) => r.phone)
	};
}

function reviewRows(rows: ImportRowInput[], snapshot: ImportSnapshot) {
	const originallyTaken = new Set(snapshot.existingPhones);
	const taken = new Set(originallyTaken);
	const planRow = createImportPlanner(snapshot);
	const changedLines: number[] = [];
	const existingLines: number[] = [];
	const ready: { row: ImportRowInput; phone: string; review: ImportReview }[] = [];
	let skippedInvalid = 0;
	let skippedExisting = 0;
	for (const row of rows) {
		const phone = normalizePhone(row.phone);
		if (!phone) {
			skippedInvalid++;
			continue;
		}
		if (taken.has(phone)) {
			if (originallyTaken.has(phone)) existingLines.push(row.line);
			skippedExisting++;
			continue;
		}
		taken.add(phone);
		const lastOrderDate = typeof row.lastOrderDate === 'string' ? row.lastOrderDate : null;
		const review = planRow({ ...row, lastOrderDate });
		if (review && importReviewKey(review) === row.reviewed) ready.push({ row, phone, review });
		else changedLines.push(row.line);
	}
	return { changedLines, existingLines, ready, skippedInvalid, skippedExisting };
}

const IMPORT_CONFLICT_RE =
	/UNIQUE constraint failed: (customer\.owner_id, customer\.phone|index ['"]product_owner_name_idx['"])/i;

function isImportWriteConflict(error: unknown): boolean {
	return hasUniqueConstraintError(error, IMPORT_CONFLICT_RE);
}

function pushChunks<T>(stmts: Stmt[], rows: T[], maxRows: number, build: (chunk: T[]) => Stmt) {
	for (let i = 0; i < rows.length; i += maxRows) {
		stmts.push(build(rows.slice(i, i + maxRows)));
	}
}

export async function importCustomers(crm: CrmScope, rows: ImportRowInput[], today: string) {
	const dateErrors: { line: number; issue: ImportDateIssue }[] = [];
	const maxDate = maxOrderDate(today);
	for (const row of rows) {
		const issue = importOrderDateIssue(row.lastOrderDate, maxDate);
		if (issue) dateErrors.push({ line: row.line, issue });
	}
	if (dateErrors.length) return { kind: 'invalid_dates', dateErrors } as const;

	const { db, ownerId } = crm;
	const snapshot = await getImportSnapshot(crm, today);
	const { changedLines, ready, skippedExisting, skippedInvalid } = reviewRows(rows, snapshot);
	if (changedLines.length) return { kind: 'review', changedLines, snapshot } as const;

	const customers: (typeof customer.$inferInsert)[] = [];
	const newProducts: (typeof product.$inferInsert)[] = [];
	const orders: (typeof customerOrder.$inferInsert)[] = [];
	const followUps: (typeof followUp.$inferInsert)[] = [];
	const activities: (typeof activity.$inferInsert)[] = [];
	const newProductIds = new Map<string, string>();
	for (const {
		row,
		phone,
		review: { product: selected, plan }
	} of ready) {
		const customerId = crypto.randomUUID();
		customers.push({
			ownerId,
			id: customerId,
			name: row.name,
			phone,
			dosePerDay: row.dosePerDay ?? 1,
			status: plan.status,
			notes: row.notes
		});
		if (plan.order && selected) {
			let productId = selected.id ?? newProductIds.get(selected.name);
			if (!productId) {
				productId = crypto.randomUUID();
				newProductIds.set(selected.name, productId);
				newProducts.push({
					ownerId,
					id: productId,
					name: selected.name,
					servingsPerUnit: selected.servingsPerUnit
				});
			}
			orders.push({
				ownerId,
				customerId,
				productId,
				orderDate: plan.order.orderDate,
				qty: plan.order.qty,
				dosePerDay: plan.order.dosePerDay,
				daysSupply: plan.order.daysSupply,
				totalPaid: null,
				createdBy: ownerId
			});
		}
		if (plan.followUp)
			followUps.push({
				ownerId,
				customerId,
				kind: plan.followUp.kind,
				dueDate: plan.followUp.dueDate,
				attempt: 1,
				contactedAt: plan.followUp.contacted ? new Date() : null
			});
		activities.push({
			ownerId,
			customerId,
			type: 'import',
			body: `Excel: ${row.lastAction ?? '-'}`,
			userId: ownerId
		});
	}
	// Chunk multi-row inserts to keep every statement under D1's 100-parameter limit in one atomic batch.
	const stmts: Stmt[] = [];
	pushChunks(stmts, customers, 10, (chunk) => db.insert(customer).values(chunk));
	pushChunks(stmts, newProducts, 15, (chunk) => db.insert(product).values(chunk));
	pushChunks(stmts, orders, 8, (chunk) => db.insert(customerOrder).values(chunk));
	pushChunks(stmts, followUps, 10, (chunk) => db.insert(followUp).values(chunk));
	pushChunks(stmts, activities, 12, (chunk) => db.insert(activity).values(chunk));
	try {
		await runBatch(db, stmts);
	} catch (error) {
		if (!isImportWriteConflict(error)) throw error;
		const fresh = await getImportSnapshot(crm);
		const updated = reviewRows(rows, fresh);
		const lines = [...new Set([...updated.changedLines, ...updated.existingLines])].sort(
			(a, b) => a - b
		);
		return { kind: 'review', changedLines: lines, snapshot: fresh } as const;
	}
	return { kind: 'saved', imported: ready.length, skippedExisting, skippedInvalid } as const;
}
