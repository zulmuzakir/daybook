import { describe, expect, it } from 'vitest';
import { initialsOf } from './format.ts';

describe('initialsOf', () => {
	it('builds up to two uppercase initials from words', () => {
		expect(initialsOf('Siti Aminah Putri')).toBe('SA');
		expect(initialsOf('  budi  ')).toBe('B');
	});

	it('preserves astral-plane code points like emojis without splitting surrogate pairs', () => {
		expect(initialsOf('😀 Budi')).toBe('😀B');
		expect(initialsOf('👋')).toBe('👋');
	});
});
