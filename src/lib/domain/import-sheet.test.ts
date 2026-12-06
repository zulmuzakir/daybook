import { describe, expect, it } from 'vitest';
import { todayIso } from './dates.ts';
import {
	HEADERS,
	IMPORT_LIMITS,
	mapCustomerSheet,
	TEMPLATE_HEADERS,
	toImportSubmission,
	type ImportSnapshot
} from './import-sheet.ts';

const snapshot: ImportSnapshot = {
	today: '2026-11-07',
	rules: { leadDays: 3, retryDays: 2, maxAttempts: 3, winbackDays: 30 },
	products: [
		{ id: 'inactive', name: 'Old product', active: false, servingsPerUnit: 10 },
		{ id: 'main', name: 'Produk utama', active: true, servingsPerUnit: 1 }
	],
	existingPhones: []
};
const header = [
	'No',
	'Nama Customer ',
	'No. WA',
	'Produk',
	'Qty',
	'Pola Minum',
	'Tgl Order Terakhir',
	'Last Action ',
	'Catatan'
];

describe('TEMPLATE_HEADERS', () => {
	it('matches the parsed headers', () => {
		expect(Object.values(TEMPLATE_HEADERS).map((h) => h.toLowerCase())).toEqual(
			Object.values(HEADERS)
		);
	});
});

describe('mapCustomerSheet', () => {
	it('maps rows and flags issues', () => {
		const res = mapCustomerSheet(
			[
				['Customer list'],
				header,
				[1, 'Ayu', '0812-0000-001', 'Produk utama', 50, 2, '2026-10-30', 'Sudah Follow Up', null],
				[2, 'Budi', 628120000001, null, null, null, null, null, null],
				[3, 'Cici', new Date('2026-01-01T00:00:00Z'), null, null, null, null, null, null],
				[4, '', '0811111111111', null, null, null, null, null, null]
			],
			snapshot
		);
		if ('error' in res) throw new Error('unexpected');
		expect(res.rows.map((r) => [r.line, r.name, r.status])).toEqual([
			[3, 'Ayu', 'ready'],
			[4, 'Budi', 'duplicate_in_file'],
			[5, 'Cici', 'phone_date_format']
		]);
		expect(res.rows[0]).toMatchObject({
			review: { plan: { followUp: { dueDate: '2026-11-21' } } }
		});
	});
	it('reports missing columns', () => {
		const res = mapCustomerSheet([['Nama Customer', 'Qty']], snapshot);
		expect(res).toEqual({ error: 'missing_columns', missing: ['no. wa'] });
	});
	it('fits oversized cells to the server limits instead of failing the import', () => {
		const longName = 'A'.repeat(150);
		const notes = '😀'.repeat(600);
		const res = mapCustomerSheet(
			[header, [1, longName, '081200000003', 'P'.repeat(80), 20000, 50, null, null, notes]],
			snapshot
		);
		if ('error' in res) throw new Error('unexpected');
		const [row] = res.rows;
		expect(row.name).toHaveLength(IMPORT_LIMITS.name);
		expect(row.name.endsWith('…')).toBe(true);
		expect(row.productName!.length).toBeLessThanOrEqual(IMPORT_LIMITS.productName);
		expect(row.notes!.length).toBeLessThanOrEqual(IMPORT_LIMITS.notes);
		expect(row.notes).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
		expect([row.qty, row.dosePerDay]).toEqual([null, null]);
	});

	it('uses the named inactive product and falls back to the first inactive product', () => {
		const catalog = { ...snapshot, products: snapshot.products.slice(0, 1) };
		const res = mapCustomerSheet(
			[
				header,
				[1, 'Named', '081200000010', ' old product ', 10, 1, '2026-10-24', 'Closing / Order'],
				[2, 'Default', '081200000011', null, 10, 1, '2026-10-24', 'Customer belum berminat']
			],
			catalog
		);
		if ('error' in res) throw new Error('unexpected');
		expect(res.rows).toMatchObject([
			{
				status: 'ready',
				review: {
					product: { id: 'inactive', servingsPerUnit: 10 },
					plan: {
						status: 'active',
						order: { daysSupply: 100 },
						followUp: { kind: 'reorder', dueDate: '2027-01-29' }
					}
				}
			},
			{
				status: 'ready',
				review: {
					product: { id: 'inactive', servingsPerUnit: 10 },
					plan: { status: 'dormant', order: { daysSupply: 100 }, followUp: null }
				}
			}
		]);
	});

	it('plans only eligible orders, reuses new names, and allows leads without a default', () => {
		const res = mapCustomerSheet(
			[
				header,
				[1, 'Already saved', '081200000010', 'samename', 10, 1, '2026-11-07'],
				[2, 'Missing default', '081200000011', null, 10, 1, '2026-11-07'],
				[3, 'Lead', '081200000012', 'Unused', null, null, null],
				[4, 'Creates a product', '081200000013', 'SameName', 10, 1, '2026-11-07'],
				[5, 'Reuses the product', '081200000014', ' SaMeNaMe ', 10, 1, '2026-11-07']
			],
			{ ...snapshot, products: [], existingPhones: ['6281200000010'] }
		);
		if ('error' in res) throw new Error('unexpected');
		expect(res.rows).toMatchObject([
			{ status: 'existing' },
			{ status: 'missing_default_product' },
			{ status: 'ready', review: { product: null, plan: { status: 'lead', order: null } } },
			...Array.from({ length: 2 }, () => ({
				status: 'ready',
				review: {
					product: { id: null, name: 'SameName', servingsPerUnit: 1 },
					plan: { order: { daysSupply: 10 } }
				}
			}))
		]);
	});

	it('validates mixed date cells before planning using the Jakarta calendar day', () => {
		const dates = [
			'2026-11-06',
			'8/11/2026',
			new Date('2026-11-09T00:00:00Z'),
			null,
			'2026-11-31',
			'31/11/2026',
			new Date(NaN),
			Number.MAX_VALUE,
			-Number.MAX_VALUE,
			Date.parse('2026-11-08') / 86400000 + 25569
		];
		const cells = [
			[],
			header,
			...dates.map((date, i) => [i, 'Test', `0812000000${i}`, null, 10, 1, date])
		];
		const before = todayIso(new Date('2026-11-07T16:59:59Z'));
		const after = todayIso(new Date('2026-11-07T17:00:00Z'));
		const res = mapCustomerSheet(cells, { ...snapshot, today: before });
		const next = mapCustomerSheet(cells, { ...snapshot, today: after });
		if ('error' in res || 'error' in next) throw new Error('unexpected');
		expect(res.rows.map(({ line, status }) => [line, status])).toEqual([
			[3, 'ready'],
			[4, 'ready'],
			[5, 'future_order_date'],
			[6, 'ready'],
			[7, 'invalid_order_date'],
			[8, 'invalid_order_date'],
			[9, 'invalid_order_date'],
			[10, 'invalid_order_date'],
			[11, 'invalid_order_date'],
			[12, 'ready']
		]);
		expect(next.rows[2]).toMatchObject({ status: 'ready', lastOrderDate: '2026-11-09' });
		expect(
			res.rows
				.filter((row) => row.status === 'ready')
				.map(toImportSubmission)
				.map((row) => row.lastOrderDate)
		).toEqual(['2026-11-06', '2026-11-08', null, '2026-11-08']);
	});
});
