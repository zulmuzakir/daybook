import type { ImportRow, ImportRowStatus } from '#lib/domain/import-sheet.ts';
import { followUpKindLabel } from '#lib/labels.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

export type Preview = { file: string; sheet: string; rows: ImportRow[] };
export type ReadProblem =
	| { kind: 'read' }
	| { kind: 'type' }
	| { kind: 'size' }
	| { kind: 'missing'; columns: string[]; sheet: string }
	| { kind: 'empty'; sheet: string };
export type Outcome = { imported: number; skippedExisting: number; skippedInvalid: number };
export type Failure = 'failed' | 'invalid' | 'empty' | 'review' | 'invalid_dates';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
// Thousands of rows freeze phones; reveal the rest in pages on request.
export const PREVIEW_PAGE = 200;
export const SAMPLE_ROWS = 3;

export function statusLabel(status: ImportRowStatus): string {
	switch (status) {
		case 'ready':
			return m.import_status_ready();
		case 'existing':
			return m.import_status_existing();
		case 'invalid_phone':
			return m.import_status_invalid_phone();
		case 'phone_date_format':
			return m.import_status_phone_date_format();
		case 'duplicate_in_file':
			return m.import_status_duplicate_in_file();
		case 'invalid_order_date':
			return m.import_status_invalid_order_date();
		case 'future_order_date':
			return m.error_order_date_future();
		case 'missing_default_product':
			return m.import_status_missing_default_product();
	}
}

export const chipClass: Record<ImportRowStatus, string> = {
	ready: 'text-foreground',
	existing: 'text-muted-foreground',
	invalid_phone: 'text-status-overdue',
	phone_date_format: 'text-status-overdue',
	duplicate_in_file: 'text-status-today',
	invalid_order_date: 'text-status-overdue',
	future_order_date: 'text-status-overdue',
	missing_default_product: 'text-status-overdue'
};

export function shortDay(iso: string): string {
	return new Intl.DateTimeFormat(getLocale() === 'id' ? 'id-ID' : 'en-GB', {
		timeZone: 'UTC',
		day: 'numeric',
		month: 'short'
	}).format(new Date(`${iso}T00:00:00Z`));
}

export function lastOrderDate(row: ImportRow): string {
	return row.lastOrderDate ? shortDay(row.lastOrderDate) : '—';
}

export function planLine(row: ImportRow): string {
	const followUp = row.status === 'ready' ? row.review.plan.followUp : null;
	return followUp
		? m.import_plan_due({
				kind: followUpKindLabel(followUp.kind),
				date: shortDay(followUp.dueDate)
			})
		: m.import_no_plan();
}
