import { isIsoDate, maxOrderDate } from './dates.ts';
import { FIELD_RANGES } from './limits.ts';
import { normalizePhone } from './phone.ts';
import { planImportedCustomer, type ImportPlan } from './follow-up.ts';
import type { RuleSettings } from './types.ts';

export interface ImportFields {
	line: number;
	name: string;
	phone: string | null;
	productName: string | null;
	qty: number | null;
	dosePerDay: number | null;
	lastOrderDate: string | null;
	lastAction: string | null;
	notes: string | null;
}

export type ImportDateIssue = 'invalid_order_date' | 'future_order_date';
export type ImportRowStatus =
	| 'ready'
	| 'existing'
	| 'invalid_phone'
	| 'phone_date_format'
	| 'duplicate_in_file'
	| 'missing_default_product'
	| ImportDateIssue;

export interface ImportProduct {
	id: string | null;
	name: string;
	servingsPerUnit: number;
}

export interface ImportSnapshot {
	today: string;
	rules: RuleSettings;
	products: (ImportProduct & { id: string; active: boolean })[];
	existingPhones: string[];
}

export interface ImportReview {
	product: ImportProduct | null;
	plan: ImportPlan;
}

type ReadyImportRow = ImportFields & { status: 'ready'; review: ImportReview };
export type ImportRow =
	ReadyImportRow | (ImportFields & { status: Exclude<ImportRowStatus, 'ready'> });

const productKey = (name: string) => name.trim().toLowerCase();

/** Resolves products for orders only. Each new name takes the spelling of its first ready row. */
export function createImportPlanner({ products, rules, today }: ImportSnapshot) {
	const byName = new Map<string, ImportProduct>();
	for (const { id, name, servingsPerUnit } of products) {
		const key = productKey(name);
		if (!byName.has(key)) byName.set(key, { id, name, servingsPerUnit });
	}
	const defaultProduct = products.find((p) => p.active) ?? products[0];

	return (
		row: Pick<ImportFields, 'lastAction' | 'lastOrderDate' | 'qty' | 'dosePerDay' | 'productName'>
	): ImportReview | null => {
		let selected: ImportProduct | null = null;
		if (row.lastOrderDate && row.qty) {
			const name = row.productName?.trim();
			if (name) {
				const key = productKey(name);
				selected = byName.get(key) ?? { id: null, name, servingsPerUnit: 1 };
				byName.set(key, selected);
			} else if (defaultProduct) {
				const { id, name, servingsPerUnit } = defaultProduct;
				selected = { id, name, servingsPerUnit };
			} else {
				return null;
			}
		}
		return {
			product: selected,
			plan: planImportedCustomer(
				{ ...row, servingsPerUnit: selected?.servingsPerUnit ?? 1 },
				today,
				rules
			)
		};
	};
}

/** Comparison data only. Save reconstructs the review from the owner's current snapshot. */
export function importReviewKey(review: ImportReview): string {
	return JSON.stringify([review.product, review.plan]);
}

export function toImportSubmission(row: ReadyImportRow) {
	const { line, name, phone, productName, qty, dosePerDay, lastOrderDate, lastAction, notes } = row;
	return {
		line,
		name,
		phone,
		productName,
		qty,
		dosePerDay,
		lastOrderDate,
		lastAction,
		notes,
		reviewed: importReviewKey(row.review)
	};
}

export function importOrderDateIssue(date: unknown, maxDate: string): ImportDateIssue | null {
	if (date === null) return null;
	if (typeof date !== 'string' || !isIsoDate(date)) return 'invalid_order_date';
	return date > maxDate ? 'future_order_date' : null;
}

/** Headers the Customer sheet is matched on, lowercased (cells are trimmed and lowercased). */
export const HEADERS = {
	name: 'nama customer',
	phone: 'no. wa',
	productName: 'produk',
	qty: 'qty',
	dosePerDay: 'pola minum',
	lastOrderDate: 'tgl order terakhir',
	lastAction: 'last action',
	notes: 'catatan'
} as const;
type Field = keyof typeof HEADERS;

/** The same headers as written in the downloadable template, in its column order. */
export const TEMPLATE_HEADERS = {
	name: 'Nama Customer',
	phone: 'No. WA',
	productName: 'Produk',
	qty: 'Qty',
	dosePerDay: 'Pola Minum',
	lastOrderDate: 'Tgl Order Terakhir',
	lastAction: 'Last Action',
	notes: 'Catatan'
} as const satisfies Record<Field, string>;

/** Server-side limits for imported rows. Cells are fitted to them here so one oversized cell
 * cannot reject the whole import. */
export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_LIMITS = {
	name: 100,
	productName: 60,
	lastAction: 60,
	notes: 1000,
	qty: FIELD_RANGES.qty[1],
	dosePerDay: FIELD_RANGES.dosePerDay[1]
} as const;

const cellText = (v: unknown, max: number): string | null => {
	if (v === null || v === undefined) return null;
	if (v instanceof Date) return null;
	const s = String(v).trim();
	if (s === '') return null;
	if (s.length <= max) return s;
	// Leave room for the ellipsis and never cut an emoji (surrogate pair) in half.
	let cut = s.slice(0, max - 1);
	if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
	return `${cut.trimEnd()}…`;
};

/** Positive integer up to `max`; anything else counts as missing. */
const posInt = (v: unknown, max: number): number | null => {
	const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
	return Number.isInteger(n) && n > 0 && n <= max ? n : null;
};

const pad = (n: number) => String(n).padStart(2, '0');

function parseDate(raw: unknown): string | null {
	const date =
		typeof raw === 'number' ? new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000) : raw;
	if (date instanceof Date) {
		if (!Number.isFinite(date.getTime())) return null;
		const iso = date.toISOString().split('T')[0];
		return isIsoDate(iso) ? iso : null;
	}
	if (typeof date === 'string') {
		const s = date.trim();
		if (isIsoDate(s)) return s;
		const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
		if (m) {
			const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
			return isIsoDate(iso) ? iso : null;
		}
	}
	return null;
}

export function mapCustomerSheet(
	rows: unknown[][],
	snapshot: ImportSnapshot
): { rows: ImportRow[] } | { error: 'missing_columns'; missing: string[] } {
	const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
	const headerIdx = rows.findIndex((r) => r.some((c) => norm(c) === HEADERS.name));
	if (headerIdx < 0) return { error: 'missing_columns', missing: [HEADERS.name, HEADERS.phone] };

	const cols = {} as Partial<Record<Field, number>>;
	rows[headerIdx].forEach((c, i) => {
		const h = norm(c);
		for (const f of Object.keys(HEADERS) as Field[])
			if (HEADERS[f] === h && cols[f] === undefined) cols[f] = i;
	});
	const missing = (['name', 'phone'] as const)
		.filter((f) => cols[f] === undefined)
		.map((f) => HEADERS[f]);
	if (missing.length) return { error: 'missing_columns', missing };

	const get = (r: unknown[], f: Field) => (cols[f] === undefined ? undefined : r[cols[f]]);
	const seen = new Set<string>();
	const existing = new Set(snapshot.existingPhones);
	const planRow = createImportPlanner(snapshot);
	const maxDate = maxOrderDate(snapshot.today);
	const out: ImportRow[] = [];

	for (let i = headerIdx + 1; i < rows.length; i++) {
		const r = rows[i];
		const name = cellText(get(r, 'name'), IMPORT_LIMITS.name);
		if (!name) continue;
		const rawPhone = get(r, 'phone');
		const phone = normalizePhone(rawPhone);
		const rawDate = get(r, 'lastOrderDate');
		const lastOrderDate = parseDate(rawDate);
		const blankDate = rawDate == null || (typeof rawDate === 'string' && rawDate.trim() === '');
		const dateIssue = blankDate ? null : importOrderDateIssue(lastOrderDate ?? undefined, maxDate);
		const row: ImportFields = {
			line: i + 1,
			name,
			phone,
			productName: cellText(get(r, 'productName'), IMPORT_LIMITS.productName),
			qty: posInt(get(r, 'qty'), IMPORT_LIMITS.qty),
			dosePerDay: posInt(get(r, 'dosePerDay'), IMPORT_LIMITS.dosePerDay),
			lastOrderDate,
			lastAction: cellText(get(r, 'lastAction'), IMPORT_LIMITS.lastAction),
			notes: cellText(get(r, 'notes'), IMPORT_LIMITS.notes)
		};
		if (dateIssue) out.push({ ...row, status: dateIssue });
		else if (!phone)
			out.push({
				...row,
				status: rawPhone instanceof Date ? 'phone_date_format' : 'invalid_phone'
			});
		else if (seen.has(phone)) out.push({ ...row, status: 'duplicate_in_file' });
		else if (existing.has(phone)) {
			seen.add(phone);
			out.push({ ...row, status: 'existing' });
		} else {
			const review = planRow(row);
			if (review) {
				seen.add(phone);
				out.push({ ...row, status: 'ready', review });
			} else out.push({ ...row, status: 'missing_default_product' });
		}
	}
	return { rows: out };
}
