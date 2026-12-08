<script lang="ts">
	import { resolve } from '$app/paths';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { firstName } from '#lib/format.ts';
	import InitialsAvatar from '#lib/components/initials-avatar.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import PreferenceItems from './preference-items.svelte';

	let { user }: { user: { name: string; email: string; username?: string | null; role?: string } } =
		$props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		aria-label={m.user_menu_label({ name: user.name })}
		class="flex items-center gap-2.5 rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring xl:h-12 xl:w-full xl:rounded-lg xl:px-1.5 xl:transition-colors xl:duration-(--motion-fast) xl:ease-motion xl:hover:bg-sidebar-accent/60"
	>
		<InitialsAvatar
			name={user.name}
			class="size-[34px] bg-sidebar-accent text-sm font-bold text-primary-text xl:size-[30px] xl:text-[13px]"
		/>
		<span class="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground max-xl:hidden">
			{firstName(user.name)}
		</span>
		<Ellipsis class="size-4 shrink-0 text-sidebar-muted/60 max-xl:hidden" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Content side="right" align="end" class="w-56 rounded-xl">
		<DropdownMenu.Label>
			<div class="font-medium">{user.name}</div>
			<div class="truncate text-xs font-normal text-muted-foreground">
				{user.username ? `@${user.username} · ${user.email}` : user.email}
			</div>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href={resolve('/(app)/more/account')} {...props}>
						<KeyRound aria-hidden="true" />
						{m.nav_account()}
					</a>
				{/snippet}
			</DropdownMenu.Item>
			{#if user.role === 'admin'}
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a href={resolve('/(app)/admin')} {...props}>
							<ShieldCheck aria-hidden="true" />
							{m.nav_admin()}
						</a>
					{/snippet}
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<PreferenceItems />
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<form method="post" action={resolve('/logout')}>
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<button type="submit" {...props} class={cn(props.class as string, 'w-full')}>
							{m.sign_out()}
						</button>
					{/snippet}
				</DropdownMenu.Item>
			</form>
		</DropdownMenu.Group>
	</DropdownMenu.Content>
</DropdownMenu.Root>
