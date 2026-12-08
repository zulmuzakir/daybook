<script lang="ts">
	import { enhance } from '$app/forms';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import FieldError from '#lib/components/field-error.svelte';
	import PasswordInput from '#lib/components/password-input.svelte';
	import ResponsiveDialog from '#lib/components/responsive-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { fieldError } from '#lib/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminUserRow } from '#lib/server/account-admin.ts';
	import { fieldLabel, fieldStack } from '#lib/styles.ts';

	let {
		open = $bindable(false),
		target,
		errors = {}
	}: {
		open?: boolean;
		target: AdminUserRow | null;
		errors?: Record<string, string>;
	} = $props();

	let newPassword = $derived.by(() => {
		void open;
		void target;
		return '';
	});
	let confirmPassword = $derived.by(() => {
		void open;
		void target;
		return '';
	});
	let revokeOthers = $derived.by(() => {
		void open;
		void target;
		return true;
	});

	const submit = new FormAction(async ({ result, update }) => {
		if (result.type === 'redirect') open = false;
		await update();
	});
</script>

<ResponsiveDialog
	bind:open
	title={target ? m.admin_reset_pw_title({ name: target.name }) : m.admin_action_reset_password()}
	description={target?.email}
>
	{#if target}
		<form
			id="admin-reset-pw-form"
			method="post"
			action="?/resetPassword"
			use:enhance={submit.enhance}
			class="flex flex-col gap-4"
		>
			<input type="hidden" name="userId" value={target.id} />
			<div class={fieldStack}>
				<Label for="reset-pw-new" class={fieldLabel}>{m.account_new_password()}</Label>
				<PasswordInput
					id="reset-pw-new"
					name="newPassword"
					bind:value={newPassword}
					required
					autocomplete="new-password"
					aria-invalid={errors.newPassword ? 'true' : undefined}
					aria-describedby={errors.newPassword ? 'reset-pw-new-err' : 'reset-pw-new-hint'}
				/>
				<p id="reset-pw-new-hint" class="text-ui text-muted-foreground">
					{m.account_password_min_hint()}
				</p>
				<FieldError id="reset-pw-new-err" message={fieldError('newPassword', errors.newPassword)} />
			</div>

			<div class={fieldStack}>
				<Label for="reset-pw-confirm" class={fieldLabel}>{m.account_confirm_password()}</Label>
				<PasswordInput
					id="reset-pw-confirm"
					name="confirmPassword"
					bind:value={confirmPassword}
					required
					autocomplete="new-password"
					aria-invalid={errors.confirmPassword ? 'true' : undefined}
					aria-describedby={errors.confirmPassword ? 'reset-pw-confirm-err' : undefined}
				/>
				<FieldError
					id="reset-pw-confirm-err"
					message={fieldError('confirmPassword', errors.confirmPassword)}
				/>
			</div>

			<div class="flex items-center justify-between gap-3 py-1">
				<Label for="reset-pw-revoke" class="text-sm font-normal text-foreground">
					{m.admin_reset_pw_revoke()}
				</Label>
				<Switch id="reset-pw-revoke" name="revokeOthers" bind:checked={revokeOthers} />
			</div>
		</form>
	{/if}
	{#snippet footer()}
		<div class="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
			<Button variant="outline" onclick={() => (open = false)} class="w-full md:w-auto">
				{m.cancel()}
			</Button>
			<Button
				type="submit"
				form="admin-reset-pw-form"
				disabled={submit.pending}
				aria-busy={submit.pending}
				class="w-full md:w-auto"
			>
				<BusyLabel busy={submit.pending}>{m.admin_action_reset_password()}</BusyLabel>
			</Button>
		</div>
	{/snippet}
</ResponsiveDialog>
