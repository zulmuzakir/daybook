<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import Menu from '@lucide/svelte/icons/menu';
	import { DURATION, EASE, motionMs } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { scale } from 'svelte/transition';
	import { cn } from '#lib/utils.js';
	import { badgeCount, isActive, primaryNav, type NavItem } from './nav-items.js';

	let { queueCount }: { queueCount: number } = $props();

	const tabs = primaryNav.slice(0, 3);
	const moreActive = $derived(
		['/more', '/admin', '/insights', '/import', '/settings'].some((h) =>
			isActive(page.url.pathname, h)
		)
	);

	const slotClass =
		'relative flex transition-colors duration-(--motion-fast) ease-motion h-full flex-col items-center justify-center gap-[3px] text-[11px] leading-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
	const stateClass = (active: boolean) =>
		// The active tab's icon is drawn at 2, the rest at the app-wide 1.7.
		active ? 'font-bold text-primary-text [&_svg]:stroke-2' : 'font-medium text-sidebar-muted';
</script>

{#snippet tab(item: NavItem)}
	{@const active = isActive(page.url.pathname, item.href)}
	<a
		href={resolve(item.route)}
		aria-current={active ? 'page' : undefined}
		class={cn(slotClass, stateClass(active))}
	>
		<span class="relative">
			<item.icon class="size-[22px]" aria-hidden="true" />
			{#if item.href === '/' && queueCount > 0}
				<!-- Keyed on the number: the badge pops when the queue count changes. -->
				{#key badgeCount(queueCount)}
					<span
						class="absolute -top-1 left-1/2 ml-1.5 inline-flex h-4 min-w-[18px] items-center justify-center rounded-lg bg-sidebar-primary px-1 text-[10px] leading-none font-extrabold text-sidebar-primary-foreground num"
						in:scale={{ start: 0.6, duration: motionMs(DURATION.base), easing: EASE }}
					>
						{badgeCount(queueCount)}
					</span>
				{/key}
			{/if}
		</span>
		<span>{item.label()}</span>
	</a>
{/snippet}

<!-- 72px bar plus the home-indicator inset. As on the boards, the centre "+" has a -24px top
     margin inside a vertically centred slot, so it sits about 5px above the bar. -->
<nav
	aria-label={m.nav_main_label()}
	class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-sidebar-border bg-sidebar px-1.5 pb-[env(safe-area-inset-bottom)] md:hidden"
>
	<div class="contents *:h-[66px]">
		{@render tab(tabs[0])}
		{@render tab(tabs[1])}
		<div class="flex items-center justify-center">
			<a
				href={resolve('/(app)/orders/new')}
				aria-label={m.new_order()}
				class="-mt-6 grid size-[52px] place-items-center rounded-2xl bg-sidebar-primary text-sidebar-primary-foreground shadow-[0_6px_16px_color-mix(in_oklch,var(--sidebar-primary)_35%,transparent)] transition-transform duration-(--motion-fast) ease-motion outline-none focus-visible:ring-3 focus-visible:ring-ring active:scale-95"
			>
				<Plus class="size-6 stroke-[2.2]" aria-hidden="true" />
			</a>
		</div>
		{@render tab(tabs[2])}
		<a
			href={resolve('/(app)/more')}
			aria-current={moreActive ? 'page' : undefined}
			class={cn(slotClass, stateClass(moreActive))}
		>
			<Menu class="size-[22px]" aria-hidden="true" />
			<span>{m.nav_more()}</span>
		</a>
	</div>
	<div class="col-span-5 h-1.5" aria-hidden="true"></div>
</nav>
