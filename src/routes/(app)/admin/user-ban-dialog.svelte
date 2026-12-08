<script lang="ts">
	import { enhance } from '$app/forms';
	import BanIcon from '@lucide/svelte/icons/ban';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import ResponsiveDialog from '#lib/components/responsive-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminUserRow } from '#lib/server/account-admin.ts';

	let {
		open = $bindable(false),
		target
	}: {
		open?: boolean;
		target: AdminUserRow | null;
	} = $props();

	const submit = new FormAction(async ({ result, update }) => {
		if (result.type === 'redirect') open = false;
		await update();
	});
</script>

<ResponsiveDialog
	bind:open
	confirm
	title={target ? m.admin_ban_title({ name: target.name }) : m.admin_action_ban()}
>
	{#snippet icon()}
		<span
			class="grid size-11 place-items-center rounded-full bg-alert text-destructive"
			aria-hidden="true"
		>
			<BanIcon class="size-5" />
		</span>
	{/snippet}
	<p class="text-sm leading-[21px] text-muted-foreground">{m.admin_ban_body()}</p>
	{#snippet footer()}
		<div class="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
			<Button
				variant="outline"
				class="h-12 w-full font-semibold md:h-11 md:w-auto desk:h-11"
				onclick={() => (open = false)}
			>
				{m.cancel()}
			</Button>
			{#if target}
				<form method="post" action="?/ban" use:enhance={submit.enhance} class="contents">
					<input type="hidden" name="userId" value={target.id} />
					<Button
						type="submit"
						variant="destructive-solid"
						disabled={submit.pending}
						aria-busy={submit.pending}
						class="h-12 w-full font-semibold md:h-11 md:w-auto desk:h-11"
					>
						<BusyLabel busy={submit.pending}>{m.admin_action_ban()}</BusyLabel>
					</Button>
				</form>
			{/if}
		</div>
	{/snippet}
</ResponsiveDialog>
