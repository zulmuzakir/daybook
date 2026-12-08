<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import MonitorSmartphone from '@lucide/svelte/icons/monitor-smartphone';
	import { toast } from 'svelte-sonner';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import FieldError from '#lib/components/field-error.svelte';
	import GoogleButton from '#lib/components/google-button.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import PasswordInput from '#lib/components/password-input.svelte';
	import SectionHeading from '#lib/components/section-heading.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { formatDateTime } from '#lib/domain/dates.ts';
	import { FormAction } from '#lib/form-action.svelte.ts';
	import { fieldError } from '#lib/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { fieldLabel, fieldStack } from '#lib/styles.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type AccountForm = {
		action?: string;
		errors?: Record<string, string>;
		values?: Record<string, string>;
		failed?: boolean;
	};
	const result = $derived(form as AccountForm | null | undefined);

	function errorsFor(action: string): Record<string, string> {
		if (!result || result.action !== action || !result.errors) return {};
		return result.errors;
	}

	const usernameErrors = $derived(errorsFor('username'));
	const setPwErrors = $derived(errorsFor('setPassword'));
	const changePwErrors = $derived(errorsFor('changePassword'));
	const pwErr = $derived(data.hasPassword ? changePwErrors : setPwErrors);

	let username = $derived(
		result?.action === 'username' && result.values?.username !== undefined
			? result.values.username
			: (data.accountUser.username ?? '')
	);
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let revokeOthersOnChange = $state(true);
	let linkingGoogle = $state(false);

	const usernameForm = new FormAction();
	const passwordForm = new FormAction(async ({ result: r, update }) => {
		if (r.type === 'failure' && r.data?.failed) {
			toast.error(m.action_error_server());
		}
		if (r.type === 'redirect') {
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
		}
		await update();
	});
	const sessionForm = new FormAction();

	const otherSessionCount = $derived(data.sessions.filter((s) => !s.isCurrent).length);

	function deviceSummary(ua: string | null): string {
		if (!ua) return m.account_session_unknown_device();
		const browser = /Edg\//.test(ua)
			? 'Edge'
			: /Chrome\//.test(ua) && !/Edg\//.test(ua)
				? 'Chrome'
				: /Firefox\//.test(ua)
					? 'Firefox'
					: /Safari\//.test(ua) && !/Chrome\//.test(ua)
						? 'Safari'
						: '';
		const os = /iPhone|iPad/.test(ua)
			? 'iOS'
			: /Android/.test(ua)
				? 'Android'
				: /Mac OS X/.test(ua)
					? 'macOS'
					: /Windows/.test(ua)
						? 'Windows'
						: /Linux/.test(ua)
							? 'Linux'
							: '';
		const parts = [browser, os].filter(Boolean);
		return parts.length ? parts.join(' · ') : m.account_session_unknown_device();
	}
</script>

<svelte:window onpageshow={() => (linkingGoogle = false)} />

<div class="min-h-dvh bg-card">
	<PageHeader
		title={m.account_title()}
		variant="subpage"
		back={{ href: resolve('/(app)/more'), label: m.nav_more() }}
	/>

	<div class="mx-auto max-w-xl pb-12">
		<!-- Username -->
		<section class="border-b border-rule px-4 py-5 md:px-6">
			<SectionHeading title={m.account_username_section()} />
			<p class="mt-1 text-ui leading-[18px] text-muted-foreground">{m.account_username_hint()}</p>
			<form
				method="post"
				action="?/username"
				use:enhance={usernameForm.enhance}
				class="mt-4 flex flex-col gap-4"
			>
				<div class={fieldStack}>
					<Label for="account-username" class={fieldLabel}>{m.account_username_label()}</Label>
					<Input
						id="account-username"
						name="username"
						bind:value={username}
						placeholder={m.account_username_placeholder()}
						autocomplete="username"
						autocapitalize="none"
						spellcheck="false"
						minlength={3}
						maxlength={30}
						required
						aria-invalid={usernameErrors.username ? 'true' : undefined}
						aria-describedby={usernameErrors.username ? 'account-username-error' : undefined}
						class="text-base desk:h-10 desk:text-[15px]"
					/>
					<FieldError
						id="account-username-error"
						message={fieldError('username', usernameErrors.username)}
					/>
				</div>
				<div class="flex justify-end">
					<Button
						type="submit"
						disabled={usernameForm.pending}
						aria-busy={usernameForm.pending}
						class="w-full md:w-auto"
					>
						<BusyLabel busy={usernameForm.pending}>{m.account_username_save()}</BusyLabel>
					</Button>
				</div>
			</form>
		</section>

		<!-- Password -->
		<section class="border-b border-rule px-4 py-5 md:px-6">
			<SectionHeading title={m.account_password_section()} />
			<p class="mt-1 text-ui leading-[18px] text-muted-foreground">
				{data.hasPassword ? m.account_password_change_hint() : m.account_password_set_hint()}
			</p>
			<form
				method="post"
				action={data.hasPassword ? '?/changePassword' : '?/setPassword'}
				use:enhance={passwordForm.enhance}
				class="mt-4 flex flex-col gap-4"
			>
				{#if data.hasPassword}
					<div class={fieldStack}>
						<Label for="account-current-pw" class={fieldLabel}>
							{m.account_current_password()}
						</Label>
						<PasswordInput
							id="account-current-pw"
							name="currentPassword"
							bind:value={currentPassword}
							autocomplete="current-password"
							required
							aria-invalid={changePwErrors.currentPassword ? 'true' : undefined}
							aria-describedby={changePwErrors.currentPassword
								? 'account-current-pw-error'
								: undefined}
						/>
						<FieldError
							id="account-current-pw-error"
							message={fieldError('currentPassword', changePwErrors.currentPassword)}
						/>
					</div>
				{/if}

				<div class={fieldStack}>
					<Label for="account-new-pw" class={fieldLabel}>{m.account_new_password()}</Label>
					<PasswordInput
						id="account-new-pw"
						name="newPassword"
						bind:value={newPassword}
						autocomplete="new-password"
						required
						aria-invalid={pwErr.newPassword ? 'true' : undefined}
						aria-describedby={pwErr.newPassword ? 'account-new-pw-error' : 'account-new-pw-hint'}
					/>
					<p id="account-new-pw-hint" class="text-ui text-muted-foreground">
						{m.account_password_min_hint()}
					</p>
					<FieldError
						id="account-new-pw-error"
						message={fieldError('newPassword', pwErr.newPassword)}
					/>
				</div>

				<div class={fieldStack}>
					<Label for="account-confirm-pw" class={fieldLabel}>{m.account_confirm_password()}</Label>
					<PasswordInput
						id="account-confirm-pw"
						name="confirmPassword"
						bind:value={confirmPassword}
						autocomplete="new-password"
						required
						aria-invalid={pwErr.confirmPassword ? 'true' : undefined}
						aria-describedby={pwErr.confirmPassword ? 'account-confirm-pw-error' : undefined}
					/>
					<FieldError
						id="account-confirm-pw-error"
						message={fieldError('confirmPassword', pwErr.confirmPassword)}
					/>
				</div>

				{#if data.hasPassword}
					<div class="flex items-center justify-between gap-3 py-1">
						<Label for="account-revoke-others" class="text-sm font-normal text-foreground">
							{m.account_revoke_others_on_change()}
						</Label>
						<Switch
							id="account-revoke-others"
							name="revokeOthers"
							bind:checked={revokeOthersOnChange}
						/>
					</div>
				{/if}

				<div class="flex justify-end">
					<Button
						type="submit"
						disabled={passwordForm.pending}
						aria-busy={passwordForm.pending}
						class="w-full md:w-auto"
					>
						<BusyLabel busy={passwordForm.pending}>
							{data.hasPassword
								? m.account_password_change_action()
								: m.account_password_set_action()}
						</BusyLabel>
					</Button>
				</div>
			</form>
		</section>

		<!-- Sign-in methods -->
		<section class="border-b border-rule px-4 py-5 md:px-6">
			<SectionHeading title={m.account_signin_methods()} />
			<div class="mt-3 flex flex-col divide-y divide-row-rule rounded-lg border border-rule">
				<div class="flex items-center justify-between gap-3 px-4 py-3">
					<div class="flex items-center gap-3">
						<KeyRound class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						<span class="text-sm font-medium">{m.account_method_password()}</span>
					</div>
					<span
						class="text-ui font-semibold {data.hasPassword
							? 'text-status-done'
							: 'text-status-today'}"
					>
						{data.hasPassword ? m.account_method_active() : m.account_method_not_set()}
					</span>
				</div>
				{#if data.googleEnabled || data.hasGoogle}
					<div class="flex items-center justify-between gap-3 px-4 py-3">
						<div class="min-w-0">
							<p class="text-sm font-medium">{m.account_method_google()}</p>
							<p class="truncate text-ui text-muted-foreground">{data.accountUser.email}</p>
						</div>
						<span
							class="shrink-0 text-ui font-semibold {data.hasGoogle
								? 'text-status-done'
								: 'text-muted-foreground'}"
						>
							{data.hasGoogle ? m.account_method_active() : m.account_method_not_set()}
						</span>
					</div>
				{/if}
			</div>
			{#if data.googleEnabled && !data.hasGoogle}
				<p class="mt-3 text-ui leading-[18px] text-muted-foreground">
					{m.account_link_google_hint()}
				</p>
				<form
					method="post"
					action="?/linkGoogle"
					onsubmit={() => (linkingGoogle = true)}
					class="mt-3"
				>
					<GoogleButton disabled={linkingGoogle} label={m.account_link_google()} />
				</form>
			{/if}
			{#if result?.action === 'linkGoogle' && result.failed}
				<p role="alert" class="mt-2 text-ui text-status-overdue">{m.action_error_server()}</p>
			{/if}
		</section>

		<!-- Active sessions -->
		<section class="px-4 py-5 md:px-6">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<SectionHeading title={m.account_sessions_section()} />
				{#if otherSessionCount > 0}
					<form method="post" action="?/revokeOthers" use:enhance={sessionForm.enhance}>
						<Button
							type="submit"
							variant="destructive-outline"
							size="sm"
							disabled={sessionForm.pending}
							aria-busy={sessionForm.pendingFor('all')}
							data-busy-key="all"
						>
							<BusyLabel busy={sessionForm.pendingFor('all')}>
								{m.account_sessions_sign_out_others()}
							</BusyLabel>
						</Button>
					</form>
				{/if}
			</div>
			<p class="mt-1 text-ui leading-[18px] text-muted-foreground">{m.account_sessions_hint()}</p>

			{#if data.sessions.length === 0}
				<p class="mt-4 text-sm text-muted-foreground">{m.account_sessions_empty()}</p>
			{:else}
				<div class="mt-4 divide-y divide-row-rule rounded-lg border border-rule">
					{#each data.sessions as sess (sess.id)}
						<div class="flex items-center justify-between gap-3 px-4 py-3">
							<div class="flex min-w-0 items-start gap-3">
								<MonitorSmartphone
									class="mt-0.5 size-4 shrink-0 text-muted-foreground"
									aria-hidden="true"
								/>
								<div class="min-w-0">
									<div class="flex flex-wrap items-center gap-2">
										<p class="truncate text-sm font-semibold">{deviceSummary(sess.userAgent)}</p>
										{#if sess.isCurrent}
											<span
												class="rounded bg-accent px-1.5 py-0.5 text-xs font-semibold text-primary-text"
											>
												{m.account_session_current()}
											</span>
										{/if}
									</div>
									<p class="mt-0.5 text-ui text-muted-foreground num">
										{m.account_session_last_active({
											date: formatDateTime(new Date(sess.updatedAt), getLocale())
										})}
										{#if sess.ipAddress}
											· {sess.ipAddress}
										{/if}
									</p>
								</div>
							</div>
							{#if !sess.isCurrent}
								<form method="post" action="?/revokeSession" use:enhance={sessionForm.enhance}>
									<input type="hidden" name="sessionId" value={sess.id} />
									<Button
										type="submit"
										variant="outline"
										size="sm"
										disabled={sessionForm.pending}
										aria-busy={sessionForm.pendingFor(sess.id)}
										data-busy-key={sess.id}
									>
										<BusyLabel busy={sessionForm.pendingFor(sess.id)}>
											{m.account_session_sign_out()}
										</BusyLabel>
									</Button>
								</form>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</section>
	</div>
</div>
