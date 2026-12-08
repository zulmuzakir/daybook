<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import ResponsiveDialog from '#lib/components/responsive-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	// The server requires the literal word: a second, deliberate action beyond the dialog itself.
	let typed = $derived.by(() => {
		void open;
		return '';
	});
	const confirmed = $derived(typed.trim() === 'DELETE');
	const del = new FormAction(async ({ result, update }) => {
		if (result.type === 'failure') {
			toast.error(result.data?.invalid ? m.error_invalid() : m.action_error_server());
			return;
		}
		await update();
	});
</script>

<ResponsiveDialog bind:open confirm title={m.account_delete_title()}>
	{#snippet icon()}
		<span
			class="grid size-11 place-items-center rounded-full bg-alert text-destructive"
			aria-hidden="true"
		>
			<Trash2Icon class="size-5" />
		</span>
	{/snippet}
	<div class="flex flex-col gap-3">
		<p class="text-sm leading-[21px] text-muted-foreground">{m.account_delete_body()}</p>
		<label class="flex flex-col gap-1.5">
			<span class="text-[13px] font-semibold">{m.account_delete_confirm()}</span>
			<input
				class="h-11 rounded-md border border-input bg-transparent px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				bind:value={typed}
			/>
		</label>
	</div>
	{#snippet footer()}
		<div class="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
			<Button
				variant="outline"
				class="h-12 w-full font-semibold md:h-11 md:w-auto desk:h-11"
				onclick={() => (open = false)}
			>
				{m.cancel()}
			</Button>
			<form
				method="post"
				action="{resolve('/(app)/more/delete')}?/delete"
				use:enhance={del.enhance}
				class="contents"
			>
				<input type="hidden" name="confirm" value={typed} />
				<Button
					type="submit"
					variant="destructive-solid"
					disabled={!confirmed || del.pending}
					aria-busy={del.pending}
					class="h-12 w-full font-semibold md:h-11 md:w-auto desk:h-11"
				>
					<BusyLabel busy={del.pending}>{m.account_delete_action()}</BusyLabel>
				</Button>
			</form>
		</div>
	{/snippet}
</ResponsiveDialog>
