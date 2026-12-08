import { describe, expect, it } from 'vitest';
import { isGoogleAuthEnabled } from './auth-config.ts';

describe('isGoogleAuthEnabled', () => {
	it('returns true only when explicitly enabled and credentials are present', () => {
		expect(
			isGoogleAuthEnabled({
				enabled: 'true',
				clientId: 'client-id',
				clientSecret: 'client-secret'
			})
		).toBe(true);
		expect(
			isGoogleAuthEnabled({
				enabled: ' TRUE ',
				clientId: ' client-id ',
				clientSecret: ' client-secret '
			})
		).toBe(true);
	});

	it('returns false when disabled, unset, or missing credentials', () => {
		expect(
			isGoogleAuthEnabled({ enabled: '', clientId: 'client-id', clientSecret: 'client-secret' })
		).toBe(false);
		expect(
			isGoogleAuthEnabled({
				enabled: 'false',
				clientId: 'client-id',
				clientSecret: 'client-secret'
			})
		).toBe(false);
		expect(
			isGoogleAuthEnabled({ enabled: 'true', clientId: '', clientSecret: 'client-secret' })
		).toBe(false);
		expect(isGoogleAuthEnabled({ enabled: 'true', clientId: 'client-id', clientSecret: '' })).toBe(
			false
		);
	});
});
