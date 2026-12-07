<script lang="ts">
	import FieldError from '#lib/components/field-error.svelte';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { openDatePicker } from '#lib/date-picker.ts';
	import { addDays, formatDate } from '#lib/domain/dates.ts';
	import { fieldError } from '#lib/labels.ts';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { UNDO_MS, undoFollowUp } from '#lib/follow-up-undo.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import BusyLabel from '#lib/components/busy-label.svelte';

	let {
		followUpId,
		today,
		label,
		onleave
	}: {
		followUpId: string;
		today: string;
		/** As on the outcome: runs as the snooze goes out; `settled` resolves when it is over. */
		onleave?: (settled: Promise<void>) => void;
		/** Heading override, e.g. when the chips move the follow-up that an outcome just scheduled. */
		label?: string;
	} = $props();

	const locale = $derived(getLocale());
	const minDate = $derived(addDays(today, 1));
	let snoozeDate = $state(untrack(() => addDays(today, 1)));
	let errors = $state<Record<string, string>>({});
	const chipClass = 'h-11 px-4 desk:h-10';

	const snooze = new FormAction(async ({ result, update, formData }) => {
		if (result.type === 'success') {
			const d = String(formData.get('dueDate') ?? '');
			const u = result.data?.undo;
			toast.success(m.today_snoozed({ date: formatDate(d, locale, 'short') }), {
				duration: UNDO_MS,
				action: {
					label: m.undo(),
					onClick: () => {
						// The page may still be hiding the row while the reload runs.
						snooze.settle();
						return undoFollowUp('undoSnooze', u);
					}
				}
			});
			await update();
		} else if (result.type === 'failure') {
			errors = (result.data?.errors as Record<string, string> | undefined) ?? {};
			await update({ reset: false });
		} else await update();
	});
</script>

<!-- "Tunda ke  [Besok] [+3 hari] [+7 hari]", then a custom date for anything else. -->
<section class="flex flex-col gap-2 px-6 pb-6">
	<form
		method="post"
		action="?/snooze"
		use:enhance={snooze.optimistic((settled) => onleave?.(settled))}
		class="flex flex-wrap items-center gap-2"
	>
		<h3 class="mr-0.5 text-ui font-normal text-muted-foreground">
			{label ?? m.card_snooze_label()}
		</h3>
		<input type="hidden" name="followUpId" value={followUpId} />
		<Button
			type="submit"
			name="dueDate"
			value={addDays(today, 1)}
			variant="secondary"
			class={chipClass}
			disabled={snooze.pending}
			aria-busy={snooze.pendingFor(addDays(today, 1))}
		>
			<BusyLabel busy={snooze.pendingFor(addDays(today, 1))}>{m.snooze_tomorrow()}</BusyLabel>
		</Button>
		<Button
			type="submit"
			name="dueDate"
			value={addDays(today, 3)}
			variant="secondary"
			class={chipClass}
			disabled={snooze.pending}
			aria-busy={snooze.pendingFor(addDays(today, 3))}
		>
			<BusyLabel busy={snooze.pendingFor(addDays(today, 3))}>
				{m.today_plus_days({ count: 3 })}
			</BusyLabel>
		</Button>
		<Button
			type="submit"
			name="dueDate"
			value={addDays(today, 7)}
			variant="secondary"
			class={chipClass}
			disabled={snooze.pending}
			aria-busy={snooze.pendingFor(addDays(today, 7))}
		>
			<BusyLabel busy={snooze.pendingFor(addDays(today, 7))}>
				{m.today_plus_days({ count: 7 })}
			</BusyLabel>
		</Button>
		<Input
			type="date"
			bind:value={snoozeDate}
			onclick={openDatePicker}
			min={minDate}
			aria-label={m.today_snooze_date()}
			aria-invalid={errors.dueDate ? true : undefined}
			class="h-11 w-auto px-3 text-base desk:h-10 desk:text-sm"
		/>
		<Button
			type="submit"
			name="dueDate"
			value={snoozeDate}
			data-busy-key="custom"
			variant="outline"
			class={chipClass}
			disabled={!snoozeDate || snooze.pending}
			aria-busy={snooze.pendingFor('custom')}
		>
			<BusyLabel busy={snooze.pendingFor('custom')}>{m.snooze()}</BusyLabel>
		</Button>
	</form>
	<FieldError message={fieldError('snoozeDate', errors.dueDate)} />
</section>
