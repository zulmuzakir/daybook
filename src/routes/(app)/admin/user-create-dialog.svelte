<script lang="ts">
	import { enhance } from '$app/forms';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import FieldError from '#lib/components/field-error.svelte';
	import PasswordInput from '#lib/components/password-input.svelte';
	import ResponsiveDialog from '#lib/components/responsive-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { fieldError } from '#lib/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { fieldLabel, fieldStack, segment } from '#lib/styles.ts';

	let {
		open = $bindable(false),
		errors = {},
		values = {}
	}: {
		open?: boolean;
		errors?: Record<string, string>;
		values?: Record<string, string>;
	} = $props();

	let name = $derived.by(() => {
		void open;
		return values.name ?? '';
	});
	let email = $derived.by(() => {
		void open;
		return values.email ?? '';
	});
	let username = $derived.by(() => {
		void open;
		return values.username ?? '';
	});
	let password = $derived.by(() => {
		void open;
		return '';
	});
	let role = $derived.by(() => {
		void open;
		return values.role === 'admin' ? 'admin' : 'user';
	});

	const submit = new FormAction(async ({ result, update }) => {
		if (result.type === 'redirect') open = false;
		await update();
	});
</script>

<ResponsiveDialog bind:open title={m.admin_create_title()} description={m.admin_create_desc()}>
	<form
		id="admin-create-form"
		method="post"
		action="?/create"
		use:enhance={submit.enhance}
		class="flex flex-col gap-4"
	>
		<div class={fieldStack}>
			<Label for="create-user-name" class={fieldLabel}>{m.admin_field_name()}</Label>
			<Input
				id="create-user-name"
				name="name"
				bind:value={name}
				required
				maxlength={100}
				autocomplete="off"
				aria-invalid={errors.name ? 'true' : undefined}
				aria-describedby={errors.name ? 'create-user-name-err' : undefined}
			/>
			<FieldError id="create-user-name-err" message={fieldError('name', errors.name)} />
		</div>

		<div class={fieldStack}>
			<Label for="create-user-email" class={fieldLabel}>{m.admin_field_email()}</Label>
			<Input
				id="create-user-email"
				name="email"
				type="email"
				bind:value={email}
				required
				maxlength={254}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				aria-invalid={errors.email ? 'true' : undefined}
				aria-describedby={errors.email ? 'create-user-email-err' : undefined}
			/>
			<FieldError id="create-user-email-err" message={fieldError('email', errors.email)} />
		</div>

		<div class={fieldStack}>
			<Label for="create-user-username" class={fieldLabel}>{m.admin_field_username()}</Label>
			<Input
				id="create-user-username"
				name="username"
				bind:value={username}
				required
				minlength={3}
				maxlength={30}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				aria-invalid={errors.username ? 'true' : undefined}
				aria-describedby={errors.username ? 'create-user-username-err' : undefined}
			/>
			<FieldError id="create-user-username-err" message={fieldError('username', errors.username)} />
		</div>

		<div class={fieldStack}>
			<Label for="create-user-password" class={fieldLabel}>{m.admin_field_password()}</Label>
			<PasswordInput
				id="create-user-password"
				name="password"
				bind:value={password}
				required
				autocomplete="new-password"
				aria-invalid={errors.password ? 'true' : undefined}
				aria-describedby={errors.password ? 'create-user-password-err' : 'create-user-pw-hint'}
			/>
			<p id="create-user-pw-hint" class="text-ui text-muted-foreground">
				{m.account_password_min_hint()}
			</p>
			<FieldError id="create-user-password-err" message={fieldError('password', errors.password)} />
		</div>

		<div class={fieldStack}>
			<span id="create-user-role-label" class={fieldLabel}>{m.admin_field_role()}</span>
			<input type="hidden" name="role" value={role} />
			<ToggleGroup.Root
				type="single"
				size="sm"
				spacing={0.5}
				aria-labelledby="create-user-role-label"
				class="flex rounded-[8px] bg-secondary p-[3px]"
				bind:value={() => role, (v) => v && (role = v as 'user' | 'admin')}
			>
				<ToggleGroup.Item value="user" class={segment}>{m.admin_role_user()}</ToggleGroup.Item>
				<ToggleGroup.Item value="admin" class={segment}>{m.admin_role_admin()}</ToggleGroup.Item>
			</ToggleGroup.Root>
		</div>
	</form>
	{#snippet footer()}
		<div class="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
			<Button variant="outline" onclick={() => (open = false)} class="w-full md:w-auto">
				{m.cancel()}
			</Button>
			<Button
				type="submit"
				form="admin-create-form"
				disabled={submit.pending}
				aria-busy={submit.pending}
				class="w-full md:w-auto"
			>
				<BusyLabel busy={submit.pending}>{m.admin_add_user()}</BusyLabel>
			</Button>
		</div>
	{/snippet}
</ResponsiveDialog>
