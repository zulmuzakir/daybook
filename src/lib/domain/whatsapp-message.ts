import * as v from 'valibot';

/** The exact text sent to WhatsApp and recorded in the activity log. */
export const whatsAppMessage = v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(1000));
