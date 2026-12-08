import { readFile, readdir } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy, type PlatformProxy } from 'wrangler';
import { getDb, type Db } from '#lib/server/db/index.ts';
import type { QueueRowItem } from '#lib/queue.ts';
import { addDays, todayIso } from '#lib/domain/dates.ts';
import {
	IMPORT_MAX_ROWS,
	mapCustomerSheet,
	TEMPLATE_HEADERS,
	toImportSubmission
} from '#lib/domain/import-sheet.ts';
import { instrumentD1, newDbStats } from '#lib/server/db/timing.ts';
import { load as layout } from '../../../routes/(app)/+layout.server.ts';
import { actions as queueActions, load as queue } from '../../../routes/(app)/+page.server.ts';
import { load as customers } from '../../../routes/(app)/customers/+page.server.ts';
import { actions as newCustomer } from '../../../routes/(app)/customers/new/+page.server.ts';
import {
	actions as detailActions,
	load as detail
} from '../../../routes/(app)/customers/[id]/+page.server.ts';
import {
	actions as editActions,
	load as edit
} from '../../../routes/(app)/customers/[id]/edit/+page.server.ts';
import {
	actions as importActions,
	load as importPreview
} from '../../../routes/(app)/import/+page.server.ts';
import { actions as deleteAccountActions } from '../../../routes/(app)/more/delete/+page.server.ts';
import { GET as picker } from '../../../routes/(app)/orders/new/customers/+server.ts';
import {
	actions as orderActions,
	load as newOrder
} from '../../../routes/(app)/orders/new/+page.server.ts';
import {
	actions as settingsActions,
	load as settings
} from '../../../routes/(app)/settings/+page.server.ts';
import { createCustomer, findByPhone, getCustomerDetail } from './customers.ts';
import { createOrder, deleteOrder, listOrders } from './orders.ts';
import {
	createProduct,
	getRules,
	listProducts,
	toTemplates,
	templatesQuery,
	updateProduct,
	updateRules
} from './settings.ts';
import { getInsights } from './insights.ts';
import { markSent, queueCount, recordOutcome, schedule, snooze } from './follow-ups.ts';
import type { CrmScope } from './scope.ts';

let platform: PlatformProxy<{ DB: D1Database }> | undefined;
let d1: D1Database;
let db: Db;
const date = '2025-05-12';
const today = todayIso();
const phone = '628123456789';
const defaults = { leadDays: 3, retryDays: 2, maxAttempts: 3, winbackDays: 30 };
const defaultTemplates = {
	reorder:
		'Halo Kak {nama}, ini {cs}. Stok {produk} Kakak kira-kira tinggal beberapa hari lagi. Mau sekalian disiapkan order berikutnya supaya minumnya nggak terputus?',
	retry:
		'Halo Kak {nama}, {cs} lagi ya. Kemarin sempat tanya soal {produk}. Kalau mau lanjut order, kabari saja ya Kak.',
	lead: 'Halo Kak {nama}, ini {cs}. Terima kasih sudah tertarik dengan {produk}. Ada yang bisa {cs} bantu jelaskan?',
	winback:
		'Halo Kak {nama}, apa kabar? Sudah lama nggak minum {produk} ya. Kalau mau mulai lagi, {cs} siap bantu.',
	closing:
		'Halo Kak {nama}, ini {cs}. Kemarin Kakak sempat tertarik dengan {produk}. Mau {cs} bantu siapkan ordernya sekarang?'
};
const productInput = {
	name: 'Produk utama',
	unitLabel: 'sachet',
	servingsPerUnit: 1,
	price: 12345,
	active: true
};
const orderInput = { orderDate: date, qty: 8, dosePerDay: 1, totalPaid: 85000, note: null };
const customerInput = { name: 'A private customer', phone, dosePerDay: 1, notes: null };

async function account(ownerId: string): Promise<CrmScope> {
	await d1
		.prepare('INSERT INTO "user" (id, name, email) VALUES (?, ?, ?)')
		.bind(ownerId, ownerId, `${ownerId}@example.com`)
		.run();
	return { db, ownerId };
}

beforeAll(async () => {
	platform = await getPlatformProxy<{ DB: D1Database }>({
		configPath: './wrangler.jsonc',
		persist: false,
		remoteBindings: false,
		envFiles: []
	});
	d1 = platform.env.DB;
	db = getDb(d1);
	const migrations = (await readdir('drizzle')).filter((name) => name.endsWith('.sql')).sort();
	for (const file of migrations) {
		if (file.startsWith('0005_')) await account('backfill');
		const sql = await readFile(`drizzle/${file}`, 'utf8');
		await d1.batch(sql.split('--> statement-breakpoint').map((s) => d1.prepare(s.trim())));
	}
	await account('signup');
}, 15_000);

afterAll(async () => {
	await platform?.dispose();
});

async function addCustomer(crm: CrmScope, input = customerInput, due = date) {
	const result = await createCustomer(crm, input, due);
	if (!('id' in result)) throw new Error(`Duplicate fixture: ${input.phone}`);
	const joined = await getCustomerDetail(crm, result.id);
	if (!joined?.openFollowUp) throw new Error(`Missing initial follow-up: ${result.id}`);
	return { id: result.id, followUpId: joined.openFollowUp.id };
}

// Use real Request/FormData; only the unused SvelteKit event properties are omitted.
async function invoke<T>(
	handler: (event: never) => T,
	crm: CrmScope,
	options: {
		id?: string;
		path?: string;
		fields?: Record<string, string | number | boolean | null>;
	} = {}
): Promise<Awaited<T>> {
	const url = new URL(options.path ?? '/', 'http://localhost');
	const body = options.fields ? new FormData() : undefined;
	for (const [key, value] of Object.entries(options.fields ?? {})) {
		if (value !== null) body?.set(key, String(value));
	}
	return await handler({
		url,
		request: new Request(url, body ? { method: 'POST', body } : undefined),
		params: { id: options.id },
		locals: { crm, user: { id: crm.ownerId, name: crm.ownerId } }
	} as never);
}

describe('private CRM on D1', () => {
	it('logs only the validated WhatsApp snapshot for sends and resends', async () => {
		const crm = await account('whatsapp-snapshot');
		const { id, followUpId } = await addCustomer(crm, customerInput, today);
		const template = '{nama}'.repeat(150);
		expect(
			await invoke(queueActions.saveTemplate, crm, { fields: { kind: 'lead', body: template } })
		).toMatchObject({ ok: true });

		const page = await invoke(queue, crm);
		const expanded = page?.dueToday.find(
			(item: QueueRowItem) => item.followUpId === followUpId
		)?.message;
		expect(expanded).toBe(customerInput.name.repeat(150));
		const before = await getCustomerDetail(crm, id);
		for (const [body, code] of [
			[null, 'required'],
			['  ', 'required'],
			[expanded!, 'too_long']
		]) {
			for (const action of [queueActions.sent, queueActions.resend, detailActions.sent]) {
				expect(await invoke(action, crm, { id, fields: { followUpId, body } })).toMatchObject({
					status: 400,
					data: { errors: { body: code } }
				});
			}
		}
		expect(await getCustomerDetail(crm, id)).toEqual(before);

		const exact = '👋'.repeat(500);
		expect(
			await invoke(queueActions.sent, crm, { fields: { followUpId, body: ` ${exact} ` } })
		).toMatchObject({ ok: true, undo: { previousContactedAt: null } });
		expect(
			await invoke(detailActions.sent, crm, { id, fields: { followUpId, body: 'Edited text' } })
		).toMatchObject({ ok: true, undo: { previousContactedAt: expect.any(Number) } });
		const outcome = await recordOutcome(
			crm,
			followUpId,
			{ outcome: 'no_reply', nextDate: null, note: null },
			today
		);
		expect(outcome.ok).toBe(true);
		await expect(
			invoke(queueActions.sent, crm, { fields: { followUpId, body: 'Stale send' } })
		).rejects.toMatchObject({ status: 404 });
		const resend = await invoke(queueActions.resend, crm, {
			fields: { followUpId, body: ' Closed follow-up resend ' }
		});
		expect(resend).toMatchObject({ ok: true, action: 'resend' });
		const messages = (await getCustomerDetail(crm, id))?.activities
			.filter((item) => item.type === 'wa_sent')
			.map((item) => item.body);
		expect(messages).toHaveLength(3);
		expect(messages).toEqual(
			expect.arrayContaining([exact, 'Edited text', 'Closed follow-up resend'])
		);
	});

	it('provisions existing and new accounts independently and keys changes by immutable user id', async () => {
		const a = { db, ownerId: 'backfill' };
		const b = { db, ownerId: 'signup' };
		for (const crm of [a, b]) {
			const page = await invoke(settings, crm);
			expect(page).toMatchObject({ rules: defaults, templates: defaultTemplates });
			expect(page?.products).toEqual([
				{
					id: `default:${crm.ownerId}`,
					name: 'Produk utama',
					unitLabel: 'sachet',
					servingsPerUnit: 1,
					active: true,
					price: 0,
					createdAt: expect.any(Date)
				}
			]);
		}
		const changedRules = { ...defaults, leadDays: 5 };
		const editedTemplates = { ...defaultTemplates, lead: 'Hi {nama}, {cs} here' };
		expect(await invoke(settingsActions.rules, a, { fields: changedRules })).toMatchObject({
			ok: true,
			action: 'rules'
		});
		expect(await invoke(settingsActions.templates, a, { fields: editedTemplates })).toMatchObject({
			ok: true,
			action: 'templates'
		});
		expect(
			await invoke(queueActions.saveTemplate, a, {
				fields: { kind: 'retry', body: 'Retry {produk}' }
			})
		).toMatchObject({ ok: true, action: 'saveTemplate' });
		expect(await updateProduct(a, 'default:backfill', productInput)).toEqual({ ok: true });
		expect(await updateProduct(b, 'default:signup', { ...productInput, active: false })).toEqual({
			ok: false,
			errors: { active: 'last_active' }
		});
		for (const crm of [a, b])
			expect(await createProduct(crm, { ...productInput, name: 'Fiber' })).toEqual({ ok: true });
		expect(await createProduct(a, { ...productInput, name: 'fiBER' })).toEqual({
			ok: false,
			errors: { name: 'duplicate' }
		});
		await d1
			.prepare('UPDATE "user" SET name = ?, email = ? WHERE id = ?')
			.bind('Renamed', 'renamed@example.com', a.ownerId)
			.run();
		expect(await getRules(a)).toEqual(changedRules);
		expect(toTemplates(await templatesQuery(a))).toEqual({
			...editedTemplates,
			retry: 'Retry {produk}'
		});
		expect(await listProducts(a)).toEqual(
			expect.arrayContaining([expect.objectContaining({ id: 'default:backfill', price: 12345 })])
		);
		expect(await getRules(b)).toEqual(defaults);
		expect(toTemplates(await templatesQuery(b))).toEqual(defaultTemplates);
		expect(await listProducts(b)).toEqual(
			expect.arrayContaining([expect.objectContaining({ id: 'default:signup', price: 0 })])
		);

		const sa = await addCustomer(a);
		const sb = await addCustomer(b, { ...customerInput, name: 'B own match' });
		const duplicate = await invoke(newCustomer.default, b, {
			fields: { name: 'Repeat', phone: '08123456789', dosePreset: 1 }
		});
		expect(duplicate).toMatchObject({
			status: 400,
			data: { errors: { phone: 'duplicate' }, duplicateOf: { id: sb.id, name: 'B own match' } }
		});
		expect(await getCustomerDetail(a, sa.id)).toMatchObject({
			customer: { name: customerInput.name }
		});
	});

	it('enforces composite parents and optional links and preserves history on deletion', async () => {
		const a = await account('constraint-a');
		const b = await account('constraint-b');
		const ca = await addCustomer(a);
		const cb = await addCustomer(b);
		const otherA = await addCustomer(a, { ...customerInput, phone: '628123456780' });
		const badOrder = d1.prepare(
			'INSERT INTO customer_order (id, owner_id, customer_id, product_id, order_date, qty, dose_per_day, days_supply) VALUES (?, ?, ?, ?, ?, 8, 1, 8)'
		);
		await expect(
			badOrder.bind('bad-product', a.ownerId, ca.id, `default:${b.ownerId}`, date).run()
		).rejects.toThrow(/FOREIGN KEY/);
		await expect(
			badOrder.bind('bad-customer', a.ownerId, cb.id, `default:${a.ownerId}`, date).run()
		).rejects.toThrow(/FOREIGN KEY/);
		await expect(
			d1
				.prepare(
					"INSERT INTO follow_up (id, owner_id, customer_id, kind, due_date) VALUES ('second-open', ?, ?, 'lead', ?)"
				)
				.bind(a.ownerId, ca.id, date)
				.run()
		).rejects.toThrow(/UNIQUE/);
		const ownOrder = await createOrder(a, {
			...orderInput,
			customerId: ca.id,
			productId: `default:${a.ownerId}`
		});
		const foreignOrder = await createOrder(b, {
			...orderInput,
			customerId: cb.id,
			productId: `default:${b.ownerId}`
		});
		const badLink = d1.prepare(
			"INSERT INTO activity (id, owner_id, customer_id, type, order_id) VALUES ('bad-link', ?, ?, 'note', ?)"
		);
		await expect(badLink.bind(a.ownerId, ca.id, foreignOrder.orderId).run()).rejects.toThrow(
			/same customer and owner/
		);
		await expect(badLink.bind(a.ownerId, otherA.id, ownOrder.orderId).run()).rejects.toThrow(
			/same customer and owner/
		);
		await expect(
			d1
				.prepare('UPDATE follow_up SET order_id = ? WHERE id = ?')
				.bind(foreignOrder.orderId, ca.followUpId)
				.run()
		).rejects.toThrow(/same customer and owner/);
		await expect(
			d1.prepare('DELETE FROM product WHERE id = ?').bind(`default:${a.ownerId}`).run()
		).rejects.toThrow(/FOREIGN KEY/);
		const oldHistory = await getCustomerDetail(a, ca.id);
		await deleteOrder(a, ca.id, ownOrder.orderId);
		const after = await getCustomerDetail(a, ca.id);
		expect(after?.orders).toEqual([]);
		expect(after?.activities.map(({ id, type, body }) => ({ id, type, body }))).toEqual(
			oldHistory?.activities.map(({ id, type, body }) => ({ id, type, body }))
		);
		expect(after?.activities.find(({ type }) => type === 'order')?.orderProduct).toBeNull();
		expect(
			await d1.prepare('SELECT order_id FROM follow_up WHERE id = ?').bind(ca.followUpId).first()
		).toEqual({ order_id: null });
		await createOrder(a, {
			...orderInput,
			customerId: ca.id,
			productId: `default:${a.ownerId}`
		});
		const beforeB = await getCustomerDetail(b, cb.id);
		await d1.prepare('DELETE FROM "user" WHERE id = ?').bind(a.ownerId).run();
		for (const table of [
			'customer',
			'product',
			'customer_order',
			'follow_up',
			'activity',
			'setting',
			'message_template'
		]) {
			expect(
				await d1
					.prepare(`SELECT count(*) AS n FROM ${table} WHERE owner_id = ?`)
					.bind(a.ownerId)
					.first()
			).toEqual({ n: 0 });
		}
		expect(await getCustomerDetail(b, cb.id)).toEqual(beforeB);
		expect((await d1.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
	});

	it.each([
		['newer first', '2025-05-13', '2025-05-12', true],
		['older first', '2025-05-12', '2025-05-13', false],
		['same timestamp', '2025-05-12', '2025-05-12', false]
	] as const)(
		'schedules overlapping orders atomically: %s',
		async (_, firstDate, secondDate, contacted) => {
			const crm = await account(`overlap-${firstDate}-${secondDate}`);
			const other = await account(`other-${crm.ownerId}`);
			const target = await addCustomer(crm);
			const unrelated = await addCustomer(other);
			if (contacted) {
				await d1
					.prepare('UPDATE follow_up SET contacted_at = 1747000000000 WHERE id = ?')
					.bind(target.followUpId)
					.run();
			} else {
				await d1.prepare('DELETE FROM follow_up WHERE id = ?').bind(target.followUpId).run();
			}
			await d1.exec(
				'CREATE TRIGGER same_order_timestamp AFTER INSERT ON customer_order BEGIN UPDATE customer_order SET created_at = 1747000000000 WHERE id = NEW.id; END'
			);

			// Park the first save after its reads until the second save reaches its write batch.
			// Then commit both batches in the specified order.
			const secondReady = Promise.withResolvers<void>();
			const firstCommitted = Promise.withResolvers<void>();
			const firstAtBatch = Promise.withResolvers<void>();
			let batches = 0;
			const overlappingDb = getDb(
				new Proxy(d1, {
					get(binding, key) {
						if (key === 'batch') {
							return async (statements: D1PreparedStatement[]) => {
								if (statements.length !== 5) return binding.batch(statements);
								if (++batches === 1) {
									firstAtBatch.resolve();
									await secondReady.promise;
									try {
										return await binding.batch(statements);
									} finally {
										firstCommitted.resolve();
									}
								}
								secondReady.resolve();
								await firstCommitted.promise;
								return binding.batch(statements);
							};
						}
						const value = Reflect.get(binding, key);
						return typeof value === 'function' ? value.bind(binding) : value;
					}
				})
			);
			const saveScope: CrmScope = { ...crm, db: overlappingDb };
			const inputs = [firstDate, secondDate].map((orderDate, index) => ({
				...orderInput,
				customerId: target.id,
				productId: `default:${crm.ownerId}`,
				orderDate,
				qty: 36,
				dosePerDay: index + 2
			}));

			try {
				const first = createOrder(saveScope, inputs[0]);
				await Promise.race([firstAtBatch.promise, first]);
				const results = await Promise.all([first, createOrder(saveScope, inputs[1])]);
				const winningIndex =
					firstDate > secondDate ||
					(firstDate === secondDate && results[0].orderId > results[1].orderId)
						? 0
						: 1;
				const winner = results[winningIndex];
				const dose = inputs[winningIndex].dosePerDay;
				const due = addDays(inputs[winningIndex].orderDate, 36 / dose - 3);
				expect(results[0].nextDueDate).toBe(addDays(firstDate, 15));
				expect(results[1].nextDueDate).toBe(winningIndex === 1 ? due : null);
				const detail = await getCustomerDetail(crm, target.id);
				expect(detail).toMatchObject({
					customer: { dosePerDay: dose, status: 'active' },
					openFollowUp: { kind: 'reorder', dueDate: due }
				});
				expect(detail?.orders.map(({ id }) => id)).toEqual([
					winner.orderId,
					results[1 - winningIndex].orderId
				]);
				expect(detail?.activities.filter(({ type }) => type === 'order')).toHaveLength(2);
				expect(
					await d1
						.prepare(
							'SELECT count(*) AS n FROM follow_up WHERE customer_id = ? AND owner_id = ? AND status = ?'
						)
						.bind(target.id, crm.ownerId, 'open')
						.first('n')
				).toBe(1);
				if (contacted) {
					expect(
						await d1
							.prepare('SELECT status, outcome, order_id, contacted_at FROM follow_up WHERE id = ?')
							.bind(target.followUpId)
							.first()
					).toEqual({
						status: 'done',
						outcome: 'ordered',
						order_id: results[0].orderId,
						contacted_at: 1747000000000
					});
				}
				expect(await getCustomerDetail(other, unrelated.id)).toMatchObject({
					customer: { status: 'lead', dosePerDay: 1 },
					orders: [],
					openFollowUp: { id: unrelated.followUpId }
				});
			} finally {
				await d1.exec('DROP TRIGGER same_order_timestamp');
			}
		},
		15_000
	);

	it('rolls back the order and activity when scheduling fails', async () => {
		const crm = await account('order-rollback');
		const target = await addCustomer(crm);
		const before = await getCustomerDetail(crm, target.id);
		await d1.exec(
			"CREATE TRIGGER reject_reorder BEFORE INSERT ON follow_up WHEN NEW.kind = 'reorder' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END"
		);
		try {
			await expect(
				createOrder(crm, {
					...orderInput,
					customerId: target.id,
					productId: `default:${crm.ownerId}`
				})
			).rejects.toThrow();
			expect(await getCustomerDetail(crm, target.id)).toEqual(before);
		} finally {
			await d1.exec('DROP TRIGGER reject_reorder');
		}
	}, 15_000);

	it('keeps picker, customer, queue, orders, and every insights input private', async () => {
		const a = await account('reads-a');
		const b = await account('reads-b');
		const ca = await addCustomer(a);
		await invoke(detailActions.note, a, { id: ca.id, fields: { body: 'A-only note' } });
		await createOrder(a, {
			...orderInput,
			orderDate: '2025-04-29',
			totalPaid: 110,
			customerId: ca.id,
			productId: `default:${a.ownerId}`
		});
		await d1
			.prepare(
				"INSERT INTO activity (id, owner_id, customer_id, type, created_at) VALUES ('reads-sent', ?, ?, 'wa_sent', ?)"
			)
			.bind(a.ownerId, ca.id, Date.parse('2025-05-10T03:00:00Z'))
			.run();
		const order = await createOrder(a, {
			...orderInput,
			customerId: ca.id,
			productId: `default:${a.ownerId}`
		});
		await d1
			.prepare('UPDATE follow_up SET completed_at = ? WHERE owner_id = ? AND order_id = ?')
			.bind(Date.parse('2025-05-12T03:00:00Z'), a.ownerId, order.orderId)
			.run();
		const month = date.slice(0, 7);
		const totals = {
			ordersThisMonth: 0,
			revenueThisMonth: 0,
			previousRevenue: 0,
			repeatOrdersThisMonth: 0,
			contactedCustomersThisMonth: 0,
			convertedCustomersThisMonth: 0,
			conversion: null,
			conversionProvisional: false,
			contactsThisMonth: 0
		};
		const statsA = await getInsights(a, date, month);
		expect(statsA).toMatchObject({
			ordersThisMonth: 1,
			revenueThisMonth: 85000,
			previousRevenue: 110,
			repeatOrdersThisMonth: 1,
			contactedCustomersThisMonth: 1,
			convertedCustomersThisMonth: 1,
			conversion: 1,
			conversionProvisional: true,
			contactsThisMonth: 1,
			outcomesThisMonth: { ordered: 1 },
			repeatCustomerRate: 1
		});
		const statsB = await getInsights(b, date, month);
		expect(statsB).toMatchObject({
			...totals,
			repeatCustomerRate: null,
			customersByStatus: { active: 0, lead: 0, dormant: 0 }
		});
		expect(Object.values(statsB.outcomesThisMonth)).toEqual([0, 0, 0, 0, 0]);
		expect(statsB.last6Months.every(({ revenue, orders }) => revenue === 0 && orders === 0)).toBe(
			true
		);
		expect(statsB.dailyRevenue.every(({ revenue }) => revenue === 0)).toBe(true);
		expect(await listOrders(b, { month })).toMatchObject({ items: [], count: 0, revenue: 0 });
		for (const q of [phone, 'A private']) {
			const result = await invoke(picker, b, {
				path: `/orders/new/customers?q=${encodeURIComponent(q)}`
			});
			expect(await result.json()).toEqual({ items: [], more: false });
		}
		const result = await invoke(picker, a, { path: `/orders/new/customers?q=${phone}` });
		expect(await result.json()).toEqual({
			items: [{ id: ca.id, name: customerInput.name, phone, dosePerDay: 1, lastOrderDate: date }],
			more: false
		});
		expect(await invoke(newOrder, b, { path: `/orders/new?customer=${ca.id}` })).toMatchObject({
			preselected: null
		});
		await expect(invoke(detail, b, { id: ca.id })).rejects.toMatchObject({ status: 404 });
		await expect(invoke(edit, b, { id: ca.id })).rejects.toMatchObject({ status: 404 });
		expect(await invoke(detail, a, { id: ca.id })).toMatchObject({
			customer: { id: ca.id },
			orders: expect.arrayContaining([
				expect.objectContaining({ id: order.orderId, productName: 'Produk utama' })
			]),
			activities: expect.arrayContaining([
				expect.objectContaining({
					type: 'note',
					body: 'A-only note',
					actorName: a.ownerId,
					createdAt: expect.any(Date)
				})
			])
		});
		expect(await invoke(customers, b)).toMatchObject({
			items: [],
			total: 0,
			counts: { all: 0, active: 0, lead: 0, dormant: 0, interested: 0 }
		});
		expect(await invoke(queue, b)).toMatchObject({
			hasCustomers: false,
			doneToday: 0,
			handled: [],
			overdue: [],
			dueToday: [],
			waiting: [],
			upcoming: []
		});
		expect(await invoke(layout, b)).toMatchObject({ queueCount: 0 });
		const queueA = await invoke(queue, a);
		expect(queueA).toMatchObject({
			hasCustomers: true,
			doneToday: 1,
			handled: [{ customerId: ca.id }],
			overdue: [
				{
					customer: { id: ca.id },
					message: expect.any(String)
				}
			]
		});
		const cb = await addCustomer(b, { ...customerInput, name: 'B only' });
		await createOrder(b, {
			...orderInput,
			totalPaid: 912,
			customerId: cb.id,
			productId: `default:${b.ownerId}`
		});
		expect(await listOrders(b, { month })).toMatchObject({
			count: 1,
			revenue: 912,
			items: [{ customerId: cb.id }]
		});
		expect(await invoke(customers, b)).toMatchObject({
			total: 1,
			counts: { active: 1, all: 1 },
			items: [{ id: cb.id }]
		});
		expect(await getInsights(b, date, month)).toMatchObject({
			...totals,
			ordersThisMonth: 1,
			revenueThisMonth: 912,
			repeatCustomerRate: 0,
			dailyRevenue: expect.arrayContaining([{ date, revenue: 912 }]),
			last6Months: expect.arrayContaining([{ month, revenue: 912, orders: 1 }])
		});
		await d1
			.prepare("UPDATE follow_up SET contacted_at = ? WHERE status = 'open' AND owner_id IN (?, ?)")
			.bind(Date.parse('2025-05-10T03:00:00Z'), a.ownerId, b.ownerId)
			.run();
		await updateRules(b, { ...defaults, retryDays: 4 });
		expect(await queueCount(a, date)).toBe(1);
		expect(await queueCount(b, date)).toBe(0);
	});

	it('attributes distinct contacted customers across the Jakarta month and 14-day boundaries', async () => {
		const a = await account('cohort-a');
		const b = await account('cohort-b');
		const fixtures = [
			{
				crm: a,
				id: 'cohort-repeat',
				contacts: ['2025-10-31T17:00:00.000Z', '2025-11-01T17:00:00.000Z'],
				orders: ['2025-11-01', '2025-11-01']
			},
			{
				crm: a,
				id: 'cohort-cross-month',
				contacts: ['2025-11-30T16:59:59.999Z', '2025-11-30T17:00:00.000Z'],
				orders: ['2025-12-14']
			},
			{
				crm: a,
				id: 'cohort-day-15',
				contacts: ['2025-11-15T00:00:00.000Z'],
				orders: ['2025-11-30']
			},
			{
				crm: a,
				id: 'cohort-prior-month-only',
				contacts: ['2025-10-31T16:59:59.999Z'],
				orders: ['2025-11-03']
			},
			{
				crm: a,
				id: 'cohort-future-order',
				contacts: ['2025-11-29T00:00:00.000Z'],
				orders: ['2025-12-10']
			},
			{
				crm: a,
				id: 'cohort-before-contact',
				contacts: ['2025-11-05T00:00:00.000Z'],
				orders: ['2025-11-04']
			},
			{
				crm: a,
				id: 'cohort-note',
				type: 'note',
				contacts: ['2025-11-08T00:00:00.000Z'],
				orders: ['2025-11-08']
			},
			{
				crm: b,
				id: 'cohort-other-owner',
				contacts: ['2025-11-12T00:00:00.000Z'],
				orders: ['2025-11-27']
			}
		];
		await d1.batch(
			fixtures.flatMap(({ crm, id, contacts, orders, type }, i) => [
				d1
					.prepare('INSERT INTO customer (owner_id, id, name, phone) VALUES (?, ?, ?, ?)')
					.bind(crm.ownerId, id, id, `62812000000${i}`),
				...contacts.map((timestamp, n) =>
					d1
						.prepare(
							'INSERT INTO activity (id, owner_id, customer_id, type, created_at) VALUES (?, ?, ?, ?, ?)'
						)
						.bind(`${id}-activity-${n}`, crm.ownerId, id, type ?? 'wa_sent', Date.parse(timestamp))
				),
				...orders.map((orderDate, n) =>
					d1
						.prepare(
							'INSERT INTO customer_order (id, owner_id, customer_id, product_id, order_date, qty, dose_per_day, days_supply) VALUES (?, ?, ?, ?, ?, 1, 1, 1)'
						)
						.bind(`${id}-order-${n}`, crm.ownerId, id, `default:${crm.ownerId}`, orderDate)
				)
			])
		);

		const stats = newDbStats();
		const observed = { ...a, db: getDb(instrumentD1(d1, stats)) };
		expect(await getInsights(observed, '2025-12-09', '2025-11')).toMatchObject({
			contactsThisMonth: 6,
			contactedCustomersThisMonth: 5,
			convertedCustomersThisMonth: 1,
			conversion: 0.2,
			conversionProvisional: true
		});
		expect(stats.trips).toBe(1);
		expect(await getInsights(a, '2025-12-10', '2025-11')).toMatchObject({
			convertedCustomersThisMonth: 2,
			conversion: 0.4,
			conversionProvisional: true
		});
		for (const [day, conversionProvisional] of [
			['2025-12-14', true],
			['2025-12-15', false]
		] as const) {
			expect(await getInsights(a, day, '2025-11')).toMatchObject({
				convertedCustomersThisMonth: 3,
				conversion: 0.6,
				conversionProvisional
			});
		}
		expect(await getInsights(a, '2025-12-16', '2025-12')).toMatchObject({
			contactsThisMonth: 1,
			contactedCustomersThisMonth: 1,
			convertedCustomersThisMonth: 1,
			conversion: 1,
			conversionProvisional: false
		});
		expect(await getInsights(a, '2025-12-16', '2025-10')).toMatchObject({
			contactedCustomersThisMonth: 1,
			convertedCustomersThisMonth: 1,
			conversion: 1
		});
		expect(await getInsights(b, '2025-12-16', '2025-11')).toMatchObject({
			contactsThisMonth: 1,
			contactedCustomersThisMonth: 1,
			convertedCustomersThisMonth: 0,
			conversion: 0,
			conversionProvisional: false
		});
		expect(await getInsights(b, '2025-12-16', '2025-10')).toMatchObject({
			contactsThisMonth: 0,
			contactedCustomersThisMonth: 0,
			convertedCustomersThisMonth: 0,
			conversion: null,
			conversionProvisional: false
		});
	});

	it('rejects foreign actions and mixed undo ids without affecting either customer', async () => {
		const a = await account('actions-a');
		const b = await account('actions-b');
		const ca = await addCustomer(a, customerInput, today);
		const cb = await addCustomer(b, customerInput, today);
		const foreign = { id: ca.id };
		const dueDate = addDays(today, 3);
		const order = await createOrder(a, {
			...orderInput,
			customerId: ca.id,
			productId: `default:${a.ownerId}`
		});
		const aBefore = await getCustomerDetail(a, ca.id);
		const aOpen = aBefore!.openFollowUp!.id;
		const aSnooze = await snooze(a, aOpen, dueDate, today);
		if (!aSnooze.ok) throw new Error('Invalid snooze fixture');
		const aSent = await markSent(a, aOpen, 'A test message');
		const aProtected = await getCustomerDetail(a, ca.id);
		const bProtected = await getCustomerDetail(b, cb.id);
		for (const run of [
			() =>
				invoke(editActions.update, b, { ...foreign, fields: { ...customerInput, dosePreset: 1 } }),
			() => invoke(editActions.delete, b, foreign),
			() => invoke(detailActions.note, b, { ...foreign, fields: { body: 'not yours' } }),
			() =>
				invoke(detailActions.deleteOrder, b, { ...foreign, fields: { orderId: order.orderId } }),
			() => invoke(detailActions.deleteOrder, a, { id: cb.id, fields: { orderId: order.orderId } }),
			() => invoke(queueActions.schedule, b, { fields: { customerId: ca.id, dueDate } }),
			() =>
				invoke(orderActions.default, b, {
					fields: { ...orderInput, customerId: ca.id, productId: `default:${b.ownerId}` }
				}),
			() =>
				invoke(orderActions.default, b, {
					fields: { ...orderInput, customerId: cb.id, productId: `default:${a.ownerId}` }
				}),
			() =>
				invoke(settingsActions.updateProduct, b, {
					fields: { productId: `default:${a.ownerId}` }
				}),
			() => invoke(queueActions.sent, b, { fields: { followUpId: aOpen, body: 'not yours' } }),
			() => invoke(queueActions.resend, b, { fields: { followUpId: aOpen, body: 'not yours' } }),
			() => invoke(queueActions.outcome, b, { fields: { followUpId: aOpen, outcome: 'no_reply' } }),
			() => invoke(queueActions.snooze, b, { fields: { followUpId: aOpen, dueDate } }),
			() => invoke(queueActions.undoSent, b, { fields: { ...aSent } }),
			() => invoke(queueActions.undoSnooze, b, { fields: { ...aSnooze.undo } })
		])
			await expect(run()).rejects.toMatchObject({ status: 404 });
		expect(await invoke(queueActions.undoResend, b, { fields: { ...aSent } })).toMatchObject({
			status: 409
		});
		expect(
			await invoke(queueActions.undoOutcome, b, {
				fields: { followUpId: ca.followUpId, activityId: aSent.activityId }
			})
		).toMatchObject({ status: 409 });
		expect(await getCustomerDetail(a, ca.id)).toEqual(aProtected);
		expect(await getCustomerDetail(b, cb.id)).toEqual(bProtected);

		// Same-owner wrong customer, not just a foreign route id.
		const other = await addCustomer(a, { ...customerInput, phone: '628123456781' });
		await expect(
			invoke(detailActions.deleteOrder, a, { id: other.id, fields: { orderId: order.orderId } })
		).rejects.toMatchObject({ status: 404 });
		const sent = await invoke(queueActions.sent, b, {
			fields: { followUpId: cb.followUpId, body: 'Logged message' }
		});
		expect(sent).toMatchObject({ ok: true, action: 'sent' });
		const bSnooze = await snooze(b, cb.followUpId, dueDate, today);
		if (!bSnooze.ok) throw new Error('Invalid snooze fixture');
		const mixedState = await getCustomerDetail(b, cb.id);
		for (const id of [aSnooze.undo.activityId, sent?.undo?.activityId]) {
			expect(
				await invoke(queueActions.undoSnooze, b, {
					fields: { ...bSnooze.undo, activityId: String(id) }
				})
			).toMatchObject({ status: 409 });
		}
		expect(
			await invoke(queueActions.undoSent, b, {
				fields: { followUpId: cb.followUpId, activityId: bSnooze.undo.activityId }
			})
		).toMatchObject({ status: 409 });
		expect(
			await invoke(queueActions.undoSent, b, {
				fields: { followUpId: cb.followUpId, activityId: aSent.activityId }
			})
		).toMatchObject({ status: 409 });
		expect(await getCustomerDetail(b, cb.id)).toEqual(mixedState);
		expect(await invoke(queueActions.undoSnooze, b, { fields: { ...bSnooze.undo } })).toMatchObject(
			{ ok: true, action: 'undoSnooze' }
		);
		expect(
			await invoke(queueActions.undoSent, b, {
				fields: { followUpId: cb.followUpId, activityId: String(sent?.undo?.activityId) }
			})
		).toMatchObject({ ok: true, action: 'undoSent' });
		const aOutcome = await recordOutcome(
			a,
			aOpen,
			{ outcome: 'no_reply', note: null, nextDate: null },
			today
		);
		if (!aOutcome.ok) throw new Error('Invalid outcome fixture');
		const outcome = await invoke(queueActions.outcome, b, {
			fields: { followUpId: cb.followUpId, outcome: 'no_reply' }
		});
		expect(outcome).toMatchObject({ ok: true, action: 'outcome', nextDate: addDays(today, 2) });
		const undo = {
			followUpId: cb.followUpId,
			activityId: String(outcome?.undo?.activityId),
			nextFollowUpId: String(outcome?.undo?.nextFollowUpId)
		};
		const outcomeState = await getCustomerDetail(b, cb.id);
		expect(
			await invoke(queueActions.undoOutcome, b, {
				fields: { ...undo, nextFollowUpId: aOutcome.undo.nextFollowUpId }
			})
		).toMatchObject({ status: 409 });
		expect(
			await invoke(queueActions.undoOutcome, b, {
				fields: { ...undo, activityId: aOutcome.undo.activityId }
			})
		).toMatchObject({ status: 409 });
		expect(await getCustomerDetail(b, cb.id)).toEqual(outcomeState);
		const resend = await invoke(queueActions.resend, b, {
			fields: { followUpId: cb.followUpId, body: 'Repeat message' }
		});
		expect(resend).toMatchObject({ ok: true, action: 'resend' });
		expect(
			await invoke(queueActions.undoResend, b, {
				fields: { followUpId: cb.followUpId, activityId: String(resend?.undo?.activityId) }
			})
		).toMatchObject({ ok: true, action: 'undoResend' });
		expect(await invoke(queueActions.undoOutcome, b, { fields: undo })).toMatchObject({
			ok: true,
			action: 'undoOutcome'
		});
		expect(await getCustomerDetail(b, cb.id)).toEqual(bProtected);
		expect(
			await invoke(queueActions.snooze, b, { fields: { followUpId: cb.followUpId, dueDate } })
		).toMatchObject({ ok: true, action: 'snooze' });
		expect(
			await invoke(detailActions.note, b, { id: cb.id, fields: { body: 'Own note' } })
		).toMatchObject({ ok: true, action: 'note' });
		await expect(
			invoke(orderActions.default, b, {
				fields: {
					...orderInput,
					orderDate: today,
					customerId: cb.id,
					productId: `default:${b.ownerId}`
				}
			})
		).rejects.toMatchObject({ status: 303 });
		expect(await getCustomerDetail(b, cb.id)).toMatchObject({
			openFollowUp: { dueDate: addDays(today, 5), kind: 'reorder' },
			orders: [{ totalPaid: 85000 }]
		});
		const unscheduled = await addCustomer(b, { ...customerInput, phone: '628123456782' });
		await d1
			.prepare('DELETE FROM follow_up WHERE owner_id = ? AND id = ?')
			.bind(b.ownerId, unscheduled.followUpId)
			.run();
		expect(
			await invoke(queueActions.schedule, b, { fields: { customerId: unscheduled.id, dueDate } })
		).toMatchObject({ ok: true, action: 'schedule' });
		expect(await getCustomerDetail(b, unscheduled.id)).toMatchObject({
			openFollowUp: { dueDate, kind: 'lead' }
		});
	});

	async function importWorkbook(crm: CrmScope, cells: unknown[][]) {
		const snapshot = await invoke(importPreview, crm);
		if (!snapshot) throw new Error('Missing import snapshot');
		const mapped = mapCustomerSheet([Object.values(TEMPLATE_HEADERS), ...cells], snapshot);
		if ('error' in mapped) throw new Error('Invalid workbook fixture');
		const ready = mapped.rows.filter((row) => row.status === 'ready');
		const form = { fields: { rows: JSON.stringify(ready.map(toImportSubmission)) } };
		return { ...mapped, snapshot, form };
	}

	it('imports the reviewed plan and reuses products within the owner scope', async () => {
		const a = await account('import-a');
		const b = await account('import-b');
		const ca = await addCustomer(a);
		await updateRules(b, { ...defaults, leadDays: 7 });
		await updateProduct(b, `default:${b.ownerId}`, { ...productInput, servingsPerUnit: 10 });
		await createProduct(b, {
			...productInput,
			name: 'Old pack',
			servingsPerUnit: 8,
			active: false
		});
		const before = await getCustomerDetail(a, ca.id);
		expect(await invoke(importPreview, a)).toMatchObject({
			existingPhones: [phone],
			products: [{ name: 'Produk utama', servingsPerUnit: 1 }]
		});
		const date = addDays(today, -14);
		const workbook = [
			['Default', phone, null, 10, 1, date, 'Closing / Order'],
			['Named', '081200000002', ' oLd PaCk ', 10, 1, date, 'Tidak ada respon'],
			['New product', '081200000003', 'New pack', 10, 1, date, 'Customer belum berminat'],
			['Reused product', '081200000004', ' neW PACk ', 10, 1, date],
			['Lead', '081200000005', 'Unused name', null, null, null, 'Menunggu balasan']
		];
		const stats = newDbStats();
		const observed = { ...b, db: getDb(instrumentD1(d1, stats)) };
		const { rows, form, snapshot } = await importWorkbook(observed, workbook);
		expect(stats.trips).toBe(1);
		expect(snapshot.existingPhones).toEqual([]);
		expect(rows[0]).toMatchObject({
			review: {
				product: { id: `default:${b.ownerId}`, servingsPerUnit: 10 },
				plan: {
					order: { daysSupply: 100 },
					followUp: { kind: 'reorder', dueDate: addDays(date, 93) }
				}
			}
		});
		expect(rows[1]).toMatchObject({
			review: {
				plan: {
					status: 'dormant',
					order: { daysSupply: 80 },
					followUp: { kind: 'winback', dueDate: addDays(date, 103) }
				}
			}
		});
		expect(rows[2]).toMatchObject({ review: { plan: { status: 'dormant', followUp: null } } });
		expect(await invoke(importActions.default, observed, form)).toMatchObject({
			ok: true,
			imported: 5,
			skippedExisting: 0
		});
		expect(stats.trips).toBe(3);
		for (const row of rows) {
			if (row.status !== 'ready') throw new Error(`Unexpected skipped line ${row.line}`);
			const { product, plan } = row.review;
			const imported = await findByPhone(b, row.phone!);
			const detail = await getCustomerDetail(b, imported?.id ?? '');
			expect(detail?.customer).toMatchObject({ name: row.name, status: plan.status });
			if (plan.order)
				expect(detail?.lastOrder).toMatchObject({
					orderDate: plan.order.orderDate,
					daysSupply: plan.order.daysSupply,
					productName: product?.name
				});
			else expect(detail?.lastOrder).toBeNull();
			if (plan.followUp) {
				expect(detail?.openFollowUp).toMatchObject({
					kind: plan.followUp.kind,
					dueDate: plan.followUp.dueDate
				});
				expect(!!detail?.openFollowUp?.contactedAt).toEqual(plan.followUp.contacted);
			} else expect(detail?.openFollowUp).toBeNull();
		}
		expect((await listProducts(b)).map(({ name }) => name).sort()).toEqual([
			'New pack',
			'Old pack',
			'Produk utama'
		]);
		expect((await listProducts(a)).map(({ name }) => name)).toEqual(['Produk utama']);
		expect(await invoke(importActions.default, b, form)).toMatchObject({
			status: 400,
			data: { empty: true }
		});
		expect(await getCustomerDetail(a, ca.id)).toEqual(before);
	});

	it('skips orders missing a default product while importing rows without orders', async () => {
		const crm = await account('import-no-default');
		await d1.prepare('DELETE FROM product WHERE owner_id = ?').bind(crm.ownerId).run();
		const { rows, form } = await importWorkbook(crm, [
			['Missing default', '081200000001', null, 10, 1, today],
			['No order', '081200000002', 'Unused', null, null, null],
			['Named order', '081200000003', 'New', 10, 1, today]
		]);
		expect(rows.map(({ status }) => status)).toEqual(['missing_default_product', 'ready', 'ready']);
		expect(await invoke(importActions.default, crm, form)).toMatchObject({ ok: true, imported: 2 });
		expect((await listProducts(crm)).map(({ name }) => name)).toEqual(['New']);
	});

	it.each(['product', 'rules'] as const)(
		'refreshes the preview after a %s change and skips phones that already exist',
		async (changed) => {
			const crm = await account(`import-edited-${changed}`);
			const workbook = [
				['Already saved', phone, null, 10, 1, today],
				['Needs review', '081200000002', null, 10, 1, today]
			];
			const initial = await importWorkbook(crm, workbook);
			await addCustomer(crm);
			if (changed === 'product')
				await updateProduct(crm, `default:${crm.ownerId}`, {
					...productInput,
					servingsPerUnit: 10
				});
			else await updateRules(crm, { ...defaults, leadDays: 5 });
			const result = await invoke(importActions.default, crm, initial.form);
			expect(result).toMatchObject({
				status: 409,
				data: { changedLines: [3], snapshot: { existingPhones: [phone] } }
			});
			expect(await findByPhone(crm, '6281200000002')).toBeNull();
			const updated = await importWorkbook(crm, workbook);
			expect(updated.rows.map(({ status }) => status)).toEqual(['existing', 'ready']);
			const untouchedLine = JSON.parse(initial.form.fields.rows)[0];
			const acceptedLine = JSON.parse(updated.form.fields.rows)[0];
			expect(
				await invoke(importActions.default, crm, {
					fields: { rows: JSON.stringify([untouchedLine, acceptedLine]) }
				})
			).toMatchObject({
				ok: true,
				imported: 1,
				skippedExisting: 1
			});
		}
	);

	it.each(['phone', 'product'] as const)(
		'rolls back the whole import on an overlapping %s conflict',
		async (conflict) => {
			const crm = await account(`import-overlap-${conflict}`);
			const { form } = await importWorkbook(crm, [
				['First row', '081200000001', null, 10, 1, today],
				['Conflicting row', '081200000002', 'New pack', 10, 1, today]
			]);
			let batches = 0;
			const binding = new Proxy(d1, {
				get(target, key, receiver) {
					if (key === 'batch') {
						return async (stmts: D1PreparedStatement[]) => {
							if (++batches === 2) {
								if (conflict === 'phone')
									await addCustomer(crm, { ...customerInput, phone: '6281200000002' });
								else await createProduct(crm, { ...productInput, name: 'NEW PACK' });
							}
							return target.batch(stmts);
						};
					}
					const value: unknown = Reflect.get(target, key, receiver);
					return typeof value === 'function' ? value.bind(target) : value;
				}
			});
			const racing = { ...crm, db: getDb(binding) };
			expect(await invoke(importActions.default, racing, form)).toMatchObject({
				status: 409,
				data: { changedLines: [3], snapshot: expect.any(Object) }
			});
			expect(batches).toBe(3);
			expect(await findByPhone(crm, '6281200000001')).toBeNull();
			expect(await listOrders(crm, { month: today.slice(0, 7) })).toMatchObject({ items: [] });
		}
	);

	it('reports every invalid submitted order date before any writes, even for an existing phone', async () => {
		const crm = await account('import-invalid-date');
		await addCustomer(crm);
		const { rows } = await importWorkbook(crm, [['Valid row', '081200000002', null, 10, 1, today]]);
		const row = rows[0];
		if (row.status !== 'ready') throw new Error('Invalid workbook fixture');
		const valid = toImportSubmission(row);
		const invalid = [
			{ ...valid, line: 3, phone, lastOrderDate: '2026-02-30' },
			{ ...valid, line: 4, phone: '081200000004', lastOrderDate: addDays(today, 2) },
			{ ...valid, line: 5, phone: '081200000005', lastOrderDate: Number.MAX_VALUE }
		];
		const stats = newDbStats();
		const observed = { ...crm, db: getDb(instrumentD1(d1, stats)) };
		expect(
			await invoke(importActions.default, observed, {
				fields: { rows: JSON.stringify([valid, ...invalid]) }
			})
		).toMatchObject({
			status: 400,
			data: {
				dateErrors: [
					{ line: 3, issue: 'invalid_order_date' },
					{ line: 4, issue: 'future_order_date' },
					{ line: 5, issue: 'invalid_order_date' }
				]
			}
		});
		expect(stats.trips).toBe(0);
		expect(await findByPhone(crm, '6281200000002')).toBeNull();
	});

	it('schedules a normal order after a verified fixture outlier is corrected', async () => {
		const crm = await account('import-legacy-outlier');
		const { id } = await addCustomer(crm);
		const productId = `default:${crm.ownerId}`;
		const wrongDate = addDays(today, 300);
		const confirmedDate = addDays(today, -14);
		const outlier = await createOrder(crm, {
			...orderInput,
			orderDate: wrongDate,
			customerId: id,
			productId
		});
		await d1.batch([
			d1
				.prepare(
					'UPDATE customer_order SET order_date = ? WHERE owner_id = ? AND id = ? AND order_date = ?'
				)
				.bind(confirmedDate, crm.ownerId, outlier.orderId, wrongDate),
			d1
				.prepare(
					"UPDATE follow_up SET due_date = ? WHERE owner_id = ? AND order_id = ? AND status = 'open'"
				)
				.bind(addDays(confirmedDate, 5), crm.ownerId, outlier.orderId)
		]);
		await expect(
			invoke(orderActions.default, crm, {
				fields: { ...orderInput, orderDate: today, customerId: id, productId }
			})
		).rejects.toMatchObject({ status: 303 });
		expect(await getCustomerDetail(crm, id)).toMatchObject({
			lastOrder: { orderDate: today },
			openFollowUp: { kind: 'reorder', dueDate: addDays(today, 5) },
			orders: [{ orderDate: today }, { orderDate: confirmedDate }]
		});
	});

	it('rejects concurrent follow-up writes with 409 and handles unique write races cleanly', async () => {
		const crm = await account('race-guard');
		const target = await addCustomer(crm, customerInput, today);
		const onFirstBatch = (runBefore: () => Promise<void>): CrmScope['db'] => {
			let intercepted = false;
			return getDb(
				new Proxy(d1, {
					get(binding, key) {
						if (key === 'batch') {
							return async (statements: D1PreparedStatement[]) => {
								if (!intercepted) {
									intercepted = true;
									await runBefore();
								}
								return binding.batch(statements);
							};
						}
						const value = Reflect.get(binding, key);
						return typeof value === 'function' ? value.bind(binding) : value;
					}
				})
			);
		};
		const onInsertProduct = (runBefore: () => Promise<void>): CrmScope['db'] => {
			let intercepted = false;
			return getDb(
				new Proxy(d1, {
					get(binding, key) {
						if (key === 'prepare') {
							return (query: string) => {
								const stmt = binding.prepare(query);
								if (intercepted || !/^insert into [`"]?product[`"]?/i.test(query)) return stmt;
								return new Proxy(stmt, {
									get(t, prop) {
										const v = Reflect.get(t, prop, t);
										if (prop === 'bind') {
											return (...args: unknown[]) => {
												const bound = (v as (...a: unknown[]) => D1PreparedStatement).apply(
													t,
													args
												);
												return new Proxy(bound, {
													get(bt, bProp) {
														const bv = Reflect.get(bt, bProp, bt);
														if (
															bProp === 'run' ||
															bProp === 'all' ||
															bProp === 'first' ||
															bProp === 'raw'
														) {
															return async (...rArgs: unknown[]) => {
																if (!intercepted) {
																	intercepted = true;
																	await runBefore();
																}
																return (bv as (...a: unknown[]) => Promise<unknown>).apply(
																	bt,
																	rArgs
																);
															};
														}
														return typeof bv === 'function' ? bv.bind(bt) : bv;
													}
												});
											};
										}
										return typeof v === 'function' ? v.bind(t) : v;
									}
								});
							};
						}
						const value = Reflect.get(binding, key);
						return typeof value === 'function' ? value.bind(binding) : value;
					}
				})
			);
		};

		// Closing via a concurrent order makes recordOutcome('not_interested') and snooze return 409.
		const racedOutcomeDb = onFirstBatch(async () => {
			await createOrder(crm, {
				...orderInput,
				orderDate: today,
				customerId: target.id,
				productId: `default:${crm.ownerId}`
			});
		});
		await expect(
			recordOutcome(
				{ ...crm, db: racedOutcomeDb },
				target.followUpId,
				{ outcome: 'not_interested', nextDate: null, note: 'too late' },
				today
			)
		).rejects.toMatchObject({ status: 409 });

		const afterOrder = await getCustomerDetail(crm, target.id);
		expect(afterOrder?.customer.status).toBe('active');
		expect(afterOrder?.openFollowUp?.kind).toBe('reorder');
		expect(afterOrder?.activities.some((a) => a.type === 'outcome')).toBe(false);

		const openId = afterOrder!.openFollowUp!.id;
		const racedSnoozeDb = onFirstBatch(async () => {
			await recordOutcome(crm, openId, { outcome: 'no_reply', nextDate: null, note: null }, today);
		});
		await expect(
			snooze({ ...crm, db: racedSnoozeDb }, openId, addDays(today, 4), today)
		).rejects.toMatchObject({ status: 409 });
		expect(
			(await getCustomerDetail(crm, target.id))?.activities.some((a) => a.type === 'snooze')
		).toBe(false);

		// Concurrent schedule returns { ok: false, status: 409 } instead of throwing UNIQUE 500.
		const unscheduled = await addCustomer(crm, { ...customerInput, phone: '628123456790' }, today);
		await d1
			.prepare('DELETE FROM follow_up WHERE owner_id = ? AND id = ?')
			.bind(crm.ownerId, unscheduled.followUpId)
			.run();
		const racedScheduleDb = onFirstBatch(async () => {
			await schedule(crm, unscheduled.id, addDays(today, 2), today);
		});
		expect(
			await schedule({ ...crm, db: racedScheduleDb }, unscheduled.id, addDays(today, 5), today)
		).toEqual({ ok: false, status: 409, errors: {} });

		// Concurrent customer phone and product name inserts return duplicate results, not 500.
		const dupPhone = '628123456791';
		let winnerId = '';
		const racedCustDb = onFirstBatch(async () => {
			const res = await createCustomer(crm, { ...customerInput, phone: dupPhone }, today);
			if ('id' in res) winnerId = res.id;
		});
		expect(
			await createCustomer(
				{ ...crm, db: racedCustDb },
				{ ...customerInput, phone: dupPhone },
				today
			)
		).toEqual({ duplicateOf: { id: winnerId, name: customerInput.name } });

		const racedProdDb = onInsertProduct(async () => {
			await createProduct(crm, { ...productInput, name: 'Concurrent Pack' });
		});
		expect(
			await createProduct({ ...crm, db: racedProdDb }, { ...productInput, name: 'concurrent pack' })
		).toEqual({ ok: false, errors: { name: 'duplicate' } });
	}, 15_000);

	it('imports IMPORT_MAX_ROWS (2,000) customers in one atomic batch', async () => {
		const crm = await account('import-max-rows');
		const rows = Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => [
			`Customer ${i}`,
			`0812${String(10000000 + i)}`,
			null,
			10,
			1,
			today,
			'Closing / Order'
		]);
		const { form } = await importWorkbook(crm, rows);
		const stats = newDbStats();
		const observed = { ...crm, db: getDb(instrumentD1(d1, stats)) };
		expect(await invoke(importActions.default, observed, form)).toMatchObject({
			ok: true,
			imported: IMPORT_MAX_ROWS
		});
		expect(stats.trips).toBe(2);
		expect(
			await d1
				.prepare('SELECT count(*) AS n FROM customer WHERE owner_id = ?')
				.bind(crm.ownerId)
				.first('n')
		).toBe(IMPORT_MAX_ROWS);
	}, 30_000);

	it('deletes the signed-in account on confirmation while isolating other accounts', async () => {
		const victim = await account('delete-victim');
		const survivor = await account('delete-survivor');
		await addCustomer(victim, customerInput, today);
		await createOrder(victim, {
			...orderInput,
			orderDate: today,
			customerId: (await findByPhone(victim, phone))!.id,
			productId: `default:${victim.ownerId}`
		});
		const kept = await addCustomer(survivor, customerInput, today);

		expect(
			await invoke(deleteAccountActions.delete, victim, { fields: { confirm: 'WRONG' } })
		).toMatchObject({ status: 400, data: { invalid: true } });

		await expect(
			invoke(deleteAccountActions.delete, victim, { fields: { confirm: 'DELETE' } })
		).rejects.toMatchObject({ status: 303, location: '/login' });

		expect(
			await d1
				.prepare('SELECT count(*) AS n FROM "user" WHERE id = ?')
				.bind(victim.ownerId)
				.first('n')
		).toBe(0);
		expect(await getCustomerDetail(survivor, kept.id)).toMatchObject({
			customer: { name: customerInput.name }
		});
	});
});
