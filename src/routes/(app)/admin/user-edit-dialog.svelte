<script lang="ts">
	import { enhance } from '$app/forms';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import FieldError from '#lib/components/field-error.svelte';
	import ResponsiveDialog from '#lib/components/responsive-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { fieldError } from '#lib/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminUserRow } from '#lib/server/account-admin.ts';
	import { fieldLabel, fieldStack, segment } from '#lib/styles.ts';

	let {
		open = $bindable(false),
		target,
		errors = {},
		values = {}
	}: {
		open?: boolean;
		target: AdminUserRow | null;
		errors?: Record<string, string>;
		values?: Record<string, string>;
	} = $props();

	let name = $derived.by(() => {
		void open;
		void target;
		return values.name ?? target?.name ?? '';
	});
	let username = $derived.by(() => {
		void open;
		void target;
		return values.username ?? target?.username ?? '';
	});
	let role = $derived.by(() => {
		void open;
		void target;
		if (values.role === 'admin' || values.role === 'user') return values.role;
		return target?.role ?? 'user';
	});

	const submit = new FormAction(async ({ result, update }) => {
		if (result.type === 'redirect') open = false;
		await update();
	});
</script>

<ResponsiveDialog
	bind:open
	title={m.admin_edit_title()}
	description={target ? target.email : undefined}
>
	{#if target}
		<form
			id="admin-edit-form"
			method="post"
			action="?/update"
			use:enhance={submit.enhance}
			class="flex flex-col gap-4"
		>
			<input type="hidden" name="userId" value={target.id} />
			<div class={fieldStack}>
				<Label for="edit-user-name" class={fieldLabel}>{m.admin_field_name()}</Label>
				<Input
					id="edit-user-name"
					name="name"
					bind:value={name}
					required
					maxlength={100}
					autocomplete="off"
					aria-invalid={errors.name ? 'true' : undefined}
					aria-describedby={errors.name ? 'edit-user-name-err' : undefined}
				/>
				<FieldError id="edit-user-name-err" message={fieldError('name', errors.name)} />
			</div>

			<div class={fieldStack}>
				<Label for="edit-user-username" class={fieldLabel}>{m.admin_field_username()}</Label>
				<Input
					id="edit-user-username"
					name="username"
					bind:value={username}
					maxlength={30}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					aria-invalid={errors.username ? 'true' : undefined}
					aria-describedby={errors.username ? 'edit-user-username-err' : undefined}
				/>
				<FieldError id="edit-user-username-err" message={fieldError('username', errors.username)} />
			</div>

			<div class={fieldStack}>
				<span id="edit-user-role-label" class={fieldLabel}>{m.admin_field_role()}</span>
				<input type="hidden" name="role" value={role} />
				<ToggleGroup.Root
					type="single"
					size="sm"
					spacing={0.5}
					aria-labelledby="edit-user-role-label"
					class="flex rounded-[8px] bg-secondary p-[3px]"
					bind:value={() => role, (v) => v && (role = v as 'user' | 'admin')}
				>
					<ToggleGroup.Item value="user" class={segment}>{m.admin_role_user()}</ToggleGroup.Item>
					<ToggleGroup.Item value="admin" class={segment}>{m.admin_role_admin()}</ToggleGroup.Item>
				</ToggleGroup.Root>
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
				form="admin-edit-form"
				disabled={submit.pending}
				aria-busy={submit.pending}
				class="w-full md:w-auto"
			>
				<BusyLabel busy={submit.pending}>{m.save()}</BusyLabel>
			</Button>
		</div>
	{/snippet}
</ResponsiveDialog>
