import { describe, expect, it } from 'vitest';
import { formatAppVersion } from './version.ts';

describe('formatAppVersion', () => {
	it('appends a 7-character commit SHA when provided', () => {
		expect(formatAppVersion('0.1.0', '471d60b84073931e0afd771900b35465a8b0c8e3')).toBe(
			'0.1.0+471d60b'
		);
		expect(formatAppVersion(' 0.2.1 ', '  abcdef1  ')).toBe('0.2.1+abcdef1');
	});

	it('falls back cleanly when the commit SHA or package version is missing', () => {
		expect(formatAppVersion('0.1.0')).toBe('0.1.0');
		expect(formatAppVersion('0.1.0', '   ')).toBe('0.1.0');
		expect(formatAppVersion('', 'abc1234')).toBe('0.0.0+abc1234');
	});
});
