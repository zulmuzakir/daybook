<script lang="ts">
	import { resolve } from '$app/paths';
	import { localeName } from '#lib/components/app-shell/preference-items.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale } from '#lib/paraglide/runtime.js';
	import { segment } from '#lib/styles.ts';

	export interface LegalSection {
		title: string;
		body: string;
	}

	let {
		title,
		summary,
		sections,
		otherPage
	}: {
		title: string;
		summary: string;
		sections: LegalSection[];
		otherPage: { route: '/privacy' | '/terms'; label: string };
	} = $props();
</script>

<svelte:head>
	<title>{title} — {m.app_name()}</title>
</svelte:head>

<div class="min-h-dvh bg-background text-foreground">
	<header class="border-b border-rule bg-card">
		<div class="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5 md:px-6">
			<a
				href={resolve('/login')}
				class="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
			>
				<span
					class="grid size-8 shrink-0 place-items-center rounded-[8px] bg-accent text-sm font-extrabold text-primary-text"
					aria-hidden="true"
				>
					{m.app_name().slice(0, 1)}
				</span>
				<span class="text-base font-bold tracking-[-0.02em]">{m.app_name()}</span>
			</a>

			<div class="flex items-center gap-2.5">
				<ToggleGroup.Root
					type="single"
					size="sm"
					spacing={0.5}
					aria-label={m.language()}
					class="flex w-[124px] rounded-[8px] bg-secondary p-[3px]"
					bind:value={() => getLocale(), (v) => v && setLocale(v as never)}
				>
					{#each locales as locale (locale)}
						<ToggleGroup.Item value={locale} class={segment}>{localeName(locale)}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
				<Button href={resolve('/login')} variant="outline" size="sm">
					{m.login_title()}
				</Button>
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-3xl px-4 py-7 md:px-6 md:py-12">
		<article class="rounded-xl border border-border bg-card p-6 md:p-8">
			<header>
				<h1
					class="text-[24px] leading-[30px] font-bold tracking-[-0.02em] md:text-[26px] md:leading-8"
				>
					{title}
				</h1>
				<p class="mt-2 text-[15px] leading-[22px] text-muted-foreground">{summary}</p>
				<p class="mt-1.5 text-[13px] leading-[18px] text-muted-foreground">{m.legal_updated()}</p>
			</header>

			<div class="mt-6 flex flex-col gap-6">
				{#each sections as section (section.title)}
					<section class="border-t border-row-rule pt-6">
						<h2 class="text-[17px] leading-[22px] font-semibold">{section.title}</h2>
						<p class="mt-2 text-[15px] leading-[23px] text-muted-foreground">{section.body}</p>
					</section>
				{/each}
			</div>

			<footer
				class="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-row-rule pt-5 text-sm text-muted-foreground"
			>
				<a href={resolve(otherPage.route)} class="font-medium text-primary-text hover:underline">
					{otherPage.label}
				</a>
				<a href={resolve('/login')} class="hover:text-foreground hover:underline">
					{m.login_title()}
				</a>
			</footer>
		</article>
	</main>
</div>
