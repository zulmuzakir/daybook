<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { localeName } from '#lib/components/app-shell/preference-items.svelte';
	import BusyLabel from '#lib/components/busy-label.svelte';
	import FieldError from '#lib/components/field-error.svelte';
	import GoogleButton from '#lib/components/google-button.svelte';
	import PasswordInput from '#lib/components/password-input.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { FormAction, reportActionError } from '#lib/form-action.svelte.ts';
	import { fieldError } from '#lib/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale } from '#lib/paraglide/runtime.js';
	import { fieldLabel, fieldStack } from '#lib/styles.ts';
	import { cn } from '#lib/utils.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type LoginForm = {
		action?: 'password' | 'google';
		errors?: Record<string, string>;
		values?: Record<string, string>;
		invalidCredentials?: boolean;
		banned?: boolean;
		failed?: boolean;
	};
	const result = $derived(form as LoginForm | null | undefined);

	// The Google action redirects externally; block a second submit while that page loads.
	let signingIn = $state(false);
	let statusError = $state<string | null>(null);

	const loginAction = new FormAction(undefined, {
		onError: async (status) => {
			if (status === 429) {
				statusError = m.login_rate_limited();
				return;
			}
			if (status === 503) {
				statusError = m.login_unavailable();
				return;
			}
			await reportActionError(status);
		}
	});

	let identifier = $derived(result?.values?.identifier ?? '');
	let password = $state('');

	const fieldErrors = $derived(result?.action === 'password' && result.errors ? result.errors : {});

	const error = $derived.by(() => {
		if (statusError) return statusError;
		const urlError = page.url.searchParams.get('error');
		if (urlError === 'not_allowed') return m.login_not_allowed();
		if (urlError === 'banned' || urlError === 'BANNED_USER' || result?.banned) {
			return m.login_banned();
		}
		if (result?.invalidCredentials) return m.login_invalid_credentials();
		if (page.url.searchParams.has('error') || result?.failed) {
			return data.googleEnabled ? m.login_failed() : m.login_failed_generic();
		}
		return null;
	});

	// The brand gradient behind the hero (desktop), the whole page (tablet) and the top half (phone).
	const HERO =
		'bg-[linear-gradient(170deg,#592C82,#3F1F5E)] text-white dark:bg-[linear-gradient(170deg,#6E3E9A,#3F1F5E)]';
</script>

<!-- Returning with the Back button restores this page from cache; let the user try again. -->
<svelte:window onpageshow={() => (signingIn = false)} />

{#snippet logo(size: string)}
	<span
		class={cn(
			'grid shrink-0 place-items-center rounded-[10px] bg-accent font-extrabold text-primary-text',
			size
		)}
		aria-hidden="true"
	>
		{m.app_name().slice(0, 1)}
	</span>
{/snippet}

<!-- On the gradient: a translucent track with a white pill. On the surface (phone): a grey track. -->
{#snippet language(onHero: boolean, cls = '')}
	<div class={cn('flex items-center gap-3', cls)}>
		<span
			class={cn('text-[13px] font-semibold', onHero ? 'text-white/80' : 'text-muted-foreground')}
		>
			{m.language()}
		</span>
		<ToggleGroup.Root
			type="single"
			size="sm"
			spacing={0.5}
			aria-label={m.language()}
			class={cn('flex h-[42px] rounded-[10px] p-[3px]', onHero ? 'bg-white/15' : 'bg-secondary')}
			bind:value={() => getLocale(), (v) => v && setLocale(v as never)}
		>
			{#each locales as locale (locale)}
				<ToggleGroup.Item
					value={locale}
					class={cn(
						'h-full rounded-[8px] px-3.5 text-sm font-medium hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring data-[state=on]:bg-card data-[state=on]:font-bold data-[state=on]:text-foreground data-[state=on]:shadow-sm data-[state=on]:hover:bg-card data-[state=on]:hover:text-foreground',
						onHero
							? 'text-white/85 hover:text-white'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					{localeName(locale)}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	</div>
{/snippet}

{#snippet signIn(idPrefix: string)}
	<div class="flex flex-col gap-5">
		<div>
			<h1 class="text-[26px] leading-8 font-bold tracking-[-0.02em]">{m.login_title()}</h1>
			<p class="mt-1 text-[15px] leading-[22px] text-muted-foreground">
				{data.googleEnabled ? m.login_subtitle() : m.login_subtitle_password()}
			</p>
		</div>
		{#if error}
			<div role="alert" class="flex items-start gap-2.5 rounded-lg bg-alert px-4 py-3">
				<TriangleAlert class="mt-0.5 size-4 shrink-0 text-status-overdue" aria-hidden="true" />
				<p class="text-sm leading-5 text-alert-foreground">{error}</p>
			</div>
		{/if}
		<form
			method="post"
			action="?/password"
			use:enhance={loginAction.enhance}
			onsubmit={() => (statusError = null)}
			class="flex flex-col gap-4"
		>
			<div class={fieldStack}>
				<Label for="{idPrefix}-identifier" class={fieldLabel}>{m.login_identifier()}</Label>
				<Input
					id="{idPrefix}-identifier"
					name="identifier"
					bind:value={identifier}
					placeholder={m.login_identifier_placeholder()}
					autocomplete="username"
					autocapitalize="none"
					spellcheck="false"
					required
					aria-invalid={fieldErrors.identifier ? 'true' : undefined}
					aria-describedby={fieldErrors.identifier ? `${idPrefix}-identifier-error` : undefined}
					class="text-base desk:h-10 desk:text-[15px]"
				/>
				<FieldError
					id="{idPrefix}-identifier-error"
					message={fieldError('identifier', fieldErrors.identifier)}
				/>
			</div>
			<div class={fieldStack}>
				<Label for="{idPrefix}-password" class={fieldLabel}>{m.login_password()}</Label>
				<PasswordInput
					id="{idPrefix}-password"
					name="password"
					bind:value={password}
					autocomplete="current-password"
					required
					aria-invalid={fieldErrors.password ? 'true' : undefined}
					aria-describedby={fieldErrors.password ? `${idPrefix}-password-error` : undefined}
				/>
				<FieldError
					id="{idPrefix}-password-error"
					message={fieldError('password', fieldErrors.password)}
				/>
			</div>
			<Button
				type="submit"
				size="lg"
				disabled={loginAction.pending || signingIn}
				aria-busy={loginAction.pending}
				class="w-full"
			>
				<BusyLabel busy={loginAction.pending}>{m.login_submit()}</BusyLabel>
			</Button>
		</form>
		{#if data.googleEnabled}
			<div class="flex items-center gap-3 text-ui text-muted-foreground">
				<Separator class="flex-1" />
				<span>{m.login_or()}</span>
				<Separator class="flex-1" />
			</div>
			<form method="post" action="?/google" onsubmit={() => (signingIn = true)}>
				<GoogleButton disabled={signingIn || loginAction.pending} label={m.login_google()} />
			</form>
		{/if}
		<p class="text-[13px] leading-[19px] text-muted-foreground">{m.login_footnote()}</p>
		<div
			class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-[19px] text-muted-foreground"
		>
			<a href={resolve('/privacy')} class="hover:text-foreground hover:underline">
				{m.privacy_title()}
			</a>
			<a href={resolve('/terms')} class="hover:text-foreground hover:underline">
				{m.terms_title()}
			</a>
		</div>
	</div>
{/snippet}

<main class="min-h-dvh bg-card text-foreground">
	<!-- Desktop: gradient hero on the left, a 560px sign-in panel on the right. -->
	<div class="hidden min-h-dvh xl:grid xl:grid-cols-[minmax(0,1fr)_560px]">
		<section class={cn('flex flex-col justify-between px-14 py-12', HERO)}>
			<div class="flex items-center gap-3">
				{@render logo('size-10 text-lg')}
				<span class="text-xl font-bold tracking-[-0.02em]">{m.app_name()}</span>
			</div>
			<div class="max-w-[560px]">
				<p class="text-[44px] leading-[52px] font-bold tracking-[-0.03em]">
					{m.login_hero_title()}
				</p>
				<p class="mt-4 text-base leading-6 text-white/80">{m.login_hero_sub()}</p>
			</div>
			{@render language(true)}
		</section>
		<section class="flex items-center justify-center px-10">
			<div class="w-full max-w-[380px]">{@render signIn('desk')}</div>
		</section>
	</div>

	<!-- Tablet: a card centred on the gradient. -->
	<div
		class={cn(
			'hidden min-h-dvh flex-col items-center justify-center gap-7 px-6 py-10 md:flex xl:hidden',
			HERO
		)}
	>
		<div class="flex items-center gap-3">
			{@render logo('size-12 text-2xl')}
			<span class="text-[28px] font-bold tracking-[-0.02em]">{m.app_name()}</span>
		</div>
		<div
			class="w-full max-w-[460px] rounded-[12px] bg-card p-9 text-foreground shadow-[0_20px_50px_rgb(0_0_0/0.25)]"
		>
			{@render signIn('tab')}
		</div>
		{@render language(true)}
	</div>

	<!-- Phone: the gradient fills the top, the sign-in sheet sits under it. -->
	<div class="flex min-h-dvh flex-col md:hidden">
		<section class={cn('flex flex-1 flex-col justify-end gap-3 px-6 pt-16 pb-12', HERO)}>
			{@render logo('size-[52px] text-2xl')}
			<p class="mt-3 text-[30px] leading-9 font-bold tracking-[-0.02em]">{m.app_name()}</p>
			<p class="text-[15px] leading-[22px] text-white/80">{m.login_tagline()}</p>
		</section>
		<section
			class="-mt-4 flex flex-col gap-5 rounded-t-[16px] bg-card px-5 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
		>
			{@render signIn('mob')}
			{@render language(false, 'justify-center')}
		</section>
	</div>
</main>
