import { describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { int, optInt, parseForm } from './form.ts';

function formWith(entries: Record<string, string>) {
	const fd = new FormData();
	for (const [k, val] of Object.entries(entries)) fd.set(k, val);
	return fd;
}

describe('int and optInt', () => {
	const schema = v.object({
		qty: int(1, 10_000),
		price: int(0, 1_000_000_000),
		totalPaid: optInt(0, 10_000_000_000)
	});

	it('parses plain integers and valid thousand-grouped integers', () => {
		expect(
			parseForm(formWith({ qty: '12', price: '505.000', totalPaid: '1.250.000' }), schema)
		).toEqual({
			ok: true,
			data: { qty: 12, price: 505000, totalPaid: 1250000 }
		});
		expect(parseForm(formWith({ qty: ' 10 ', price: '10,100', totalPaid: '' }), schema)).toEqual({
			ok: true,
			data: { qty: 10, price: 10100, totalPaid: null }
		});
	});

	it('rejects negative integers as out_of_range instead of stripping the sign', () => {
		expect(parseForm(formWith({ qty: '-5', price: '-1', totalPaid: '-10' }), schema)).toEqual({
			ok: false,
			errors: { qty: 'out_of_range', price: 'out_of_range', totalPaid: 'out_of_range' },
			values: { qty: '-5', price: '-1', totalPaid: '-10' }
		});
	});

	it('rejects decimals and malformed strings as invalid', () => {
		expect(parseForm(formWith({ qty: '2.5', price: '10.50', totalPaid: '10,5' }), schema)).toEqual({
			ok: false,
			errors: { qty: 'invalid', price: 'invalid', totalPaid: 'invalid' },
			values: { qty: '2.5', price: '10.50', totalPaid: '10,5' }
		});
		expect(parseForm(formWith({ qty: '1e2', price: '12abc', totalPaid: '1.2.3' }), schema)).toEqual(
			{
				ok: false,
				errors: { qty: 'invalid', price: 'invalid', totalPaid: 'invalid' },
				values: { qty: '1e2', price: '12abc', totalPaid: '1.2.3' }
			}
		);
	});

	it('requires non-empty values for int while allowing omitted optInt', () => {
		expect(parseForm(formWith({ qty: '  ', price: '0' }), schema)).toEqual({
			ok: false,
			errors: { qty: 'required' },
			values: { qty: '  ', price: '0' }
		});
	});
});
