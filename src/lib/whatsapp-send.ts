import { browser } from '$app/env';
import type { SubmitFunction } from '$app/forms';
import { toast } from 'svelte-sonner';
import { safeParse } from 'valibot';
import { waLink } from '#lib/domain/phone.ts';
import { whatsAppMessage } from '#lib/domain/whatsapp-message.ts';
import { FormAction } from '#lib/form-action.svelte.ts';
import { sentToast } from '#lib/follow-up-undo.ts';
import { firstName } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';

type SendInput = {
	followUpId: string;
	message: string;
	customer: { phone: string; name: string };
};

function showSendError(message: string) {
	toast.error(message, { closeButton: true });
}

function reportLoggingError(status?: number) {
	if (status === 404 || status === 409) {
		showSendError(m.queue_send_stale());
	} else if (!status || status >= 500) {
		showSendError(m.queue_send_unconfirmed());
	} else {
		showSendError(m.queue_send_log_failed());
	}
}

/** A send button must open WhatsApp during the gesture and post exactly the same text. */
export function createWhatsAppSend(getInput: () => SendInput | null, onLogged?: () => void) {
	const action = new FormAction(
		async ({ result, update }) => {
			if (result.type !== 'success' || result.data?.action !== 'sent') {
				reportLoggingError(result.status);
				return;
			}
			const input = getInput();
			if (input) sentToast(firstName(input.customer.name), result.data.undo);
			onLogged?.();
			await update({ reset: false });
		},
		{ onError: reportLoggingError }
	);

	const enhance: SubmitFunction = (submission) => {
		const input = getInput();
		if (action.pending || !input) {
			submission.cancel();
			return;
		}

		// FormData converts to a well-formed Unicode string. Use that same value in the URL.
		submission.formData.set('body', input.message);
		const parsed = safeParse(whatsAppMessage, submission.formData.get('body'));
		if (!parsed.success) {
			showSendError(m.queue_send_invalid());
			submission.cancel();
			return;
		}

		submission.formData.set('followUpId', input.followUpId);
		submission.formData.set('body', parsed.output);
		const complete = action.enhance(submission);
		window.open(waLink(input.customer.phone, parsed.output), '_blank', 'noopener');
		return complete;
	};

	return {
		// Only the enhanced submit opens WhatsApp and supplies the validated body.
		get disabled() {
			return !browser || action.pending;
		},
		get pending() {
			return action.pending;
		},
		enhance
	};
}
