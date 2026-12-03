import { describe, expect, it } from 'vitest';
import { safeParse } from 'valibot';
import { whatsAppMessage } from './whatsapp-message.ts';

describe('whatsAppMessage', () => {
	it('trims before checking for a nonempty message', () => {
		expect(safeParse(whatsAppMessage, ' \n')).toMatchObject({ success: false });
		expect(safeParse(whatsAppMessage, ' \nHalo, Kak!\t')).toMatchObject({
			success: true,
			output: 'Halo, Kak!'
		});
	});

	it('accepts exactly 1,000 UTF-16 code units and rejects 1,001', () => {
		const message = '👋'.repeat(500);
		expect(safeParse(whatsAppMessage, ` ${message} `)).toMatchObject({
			success: true,
			output: message
		});
		expect(safeParse(whatsAppMessage, message + '!')).toMatchObject({ success: false });
	});
});
