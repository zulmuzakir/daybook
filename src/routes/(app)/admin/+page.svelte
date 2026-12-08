<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { toast } from 'svelte-sonner';
	import InitialsAvatar from '#lib/components/initials-avatar.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { AdminUserRow } from '#lib/server/account-admin.ts';
	import { cn } from '#lib/utils.js';
	import type { PageProps } from './$types';
	import UserBanDialog from './user-ban-dialog.svelte';
	import UserCreateDialog from './user-create-dialog.svelte';
	import UserDeleteDialog from './user-delete-dialog.svelte';
	import UserEditDialog from './user-edit-dialog.svelte';
	import UserPasswordDialog from './user-password-dialog.svelte';

	let { data, form }: PageProps = $props();

	type AdminForm = {
		action?: string;
		userId?: string;
		errors?: Record<string, string>;
		values?: Record<string, string>;
		guardError?: 'self_action' | 'last_admin';
		failed?: boolean;
	};
	const result = $derived(form as AdminForm | null | undefined);

	$effect(() => {
		if (!result) return;
		if (result.guardError === 'self_action') toast.error(m.admin_error_self());
		else if (result.guardError === 'last_admin') toast.error(m.admin_error_last_admin());
		else if (result.failed) toast.error(m.action_error_server());
	});

	let createOpen = $state(false);
	let editOpen = $state(false);
	let passwordOpen = $state(false);
	let banOpen = $state(false);
	let deleteOpen = $state(false);
	let selectedUser = $state<AdminUserRow | null>(null);

	const activeTarget = $derived(
		selectedUser ? (data.users.find((u) => u.id === selectedUser?.id) ?? selectedUser) : null
	);

	function openEdit(u: AdminUserRow) {
		selectedUser = u;
		editOpen = true;
	}
	function openPassword(u: AdminUserRow) {
		selectedUser = u;
		passwordOpen = true;
	}
	function openBan(u: AdminUserRow) {
		selectedUser = u;
		banOpen = true;
	}
	function openDelete(u: AdminUserRow) {
		selectedUser = u;
		deleteOpen = true;
	}

	const GRID =
		'grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-x-3 md:grid-cols-[44px_minmax(0,1.4fr)_110px_140px_90px_44px] md:gap-x-4 xl:grid-cols-[44px_minmax(0,1.4fr)_100px_160px_90px_80px_44px]';

	function methodsLabel(u: AdminUserRow): string {
		const list: string[] = [];
		if (u.hasPassword) list.push(m.admin_method_password());
		if (u.hasGoogle) list.push(m.admin_method_google());
		return list.length ? list.join(' · ') : m.account_method_not_set();
	}
</script>

<div class="min-h-dvh bg-card">
	<PageHeader
		title={m.admin_title()}
		variant="subpage"
		back={{ href: resolve('/(app)/more'), label: m.nav_more() }}
		backMobileOnly
	>
		{#snippet meta()}
			<span class="num">{m.admin_subtitle({ count: data.users.length })}</span>
		{/snippet}
		{#snippet actions()}
			<Button onclick={() => (createOpen = true)} class="hidden font-semibold md:inline-flex">
				<UserPlus data-icon="inline-start" aria-hidden="true" />
				{m.admin_add_user()}
			</Button>
			<Button
				variant="ghost"
				onclick={() => (createOpen = true)}
				class="px-3 font-semibold text-primary-text md:hidden"
			>
				<PlusIcon class="size-[18px]" aria-hidden="true" />
				{m.customers_add_short()}
			</Button>
		{/snippet}
	</PageHeader>

	<div
		class="{GRID} hidden h-9 border-b border-rule px-6 text-xs font-semibold text-muted-foreground md:grid xl:px-8"
		aria-hidden="true"
	>
		<span></span>
		<span>{m.admin_col_user()}</span>
		<span>{m.admin_col_role()}</span>
		<span>{m.admin_col_methods()}</span>
		<span>{m.admin_col_status()}</span>
		<span class="hidden xl:block">{m.admin_col_sessions()}</span>
		<span></span>
	</div>

	{#if data.users.length === 0}
		<p class="px-6 py-10 text-sm text-muted-foreground">{m.admin_empty()}</p>
	{:else}
		<ul>
			{#each data.users as u (u.id)}
				{@const isSelf = u.id === data.currentUserId}
				<li
					class="{GRID} min-h-20 border-b border-rule px-4 py-2.5 md:min-h-[72px] md:px-6 xl:px-8"
				>
					<InitialsAvatar
						name={u.name}
						size={44}
						class="text-base font-extrabold text-avatar-foreground"
					/>
					<div class="min-w-0">
						<div class="flex flex-wrap items-baseline gap-2">
							<p class="truncate text-[15px] leading-5 font-semibold">{u.name}</p>
							{#if isSelf}
								<span
									class="rounded bg-accent px-1.5 py-0.5 text-xs font-semibold text-primary-text"
								>
									{m.admin_you()}
								</span>
							{/if}
							{#if u.banned}
								<span class="text-xs font-semibold text-status-overdue md:hidden">
									{m.admin_status_banned()}
								</span>
							{/if}
						</div>
						<p class="truncate text-[13px] leading-[18px] text-muted-foreground">
							{u.username ? `@${u.username} · ${u.email}` : u.email}
						</p>
						<p class="mt-0.5 text-xs text-muted-foreground md:hidden">
							{u.role === 'admin' ? m.admin_role_admin() : m.admin_role_user()} · {methodsLabel(u)}
						</p>
					</div>

					<span class="hidden text-sm font-medium md:block">
						{u.role === 'admin' ? m.admin_role_admin() : m.admin_role_user()}
					</span>

					<span class="hidden truncate text-ui text-muted-foreground md:block">
						{methodsLabel(u)}
					</span>

					<span
						class="hidden text-ui font-semibold md:block {u.banned
							? 'text-status-overdue'
							: 'text-status-done'}"
					>
						{u.banned ? m.admin_status_banned() : m.admin_status_active()}
					</span>

					<span class="hidden text-ui text-muted-foreground num xl:block">
						{u.activeSessions}
					</span>

					<DropdownMenu.Root>
						<DropdownMenu.Trigger
							aria-label={m.admin_user_actions({ name: u.name })}
							class="grid size-11 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring desk:size-10"
						>
							<Ellipsis class="size-4" aria-hidden="true" />
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end" class="w-48 rounded-xl">
							<DropdownMenu.Group>
								<DropdownMenu.Item onclick={() => openEdit(u)}>
									{m.admin_action_edit()}
								</DropdownMenu.Item>
								<DropdownMenu.Item onclick={() => openPassword(u)}>
									{m.admin_action_reset_password()}
								</DropdownMenu.Item>
								<form method="post" action="?/revokeSessions" use:enhance class="contents">
									<input type="hidden" name="userId" value={u.id} />
									<DropdownMenu.Item>
										{#snippet child({ props })}
											<button type="submit" {...props} class={cn(props.class as string, 'w-full')}>
												{m.admin_action_revoke_sessions()}
											</button>
										{/snippet}
									</DropdownMenu.Item>
								</form>
							</DropdownMenu.Group>
							{#if !isSelf}
								<DropdownMenu.Separator />
								<DropdownMenu.Group>
									{#if u.banned}
										<form method="post" action="?/unban" use:enhance class="contents">
											<input type="hidden" name="userId" value={u.id} />
											<DropdownMenu.Item>
												{#snippet child({ props })}
													<button
														type="submit"
														{...props}
														class={cn(props.class as string, 'w-full')}
													>
														{m.admin_action_unban()}
													</button>
												{/snippet}
											</DropdownMenu.Item>
										</form>
									{:else}
										<DropdownMenu.Item onclick={() => openBan(u)}>
											{m.admin_action_ban()}
										</DropdownMenu.Item>
									{/if}
									<DropdownMenu.Item variant="destructive" onclick={() => openDelete(u)}>
										{m.admin_action_delete()}
									</DropdownMenu.Item>
								</DropdownMenu.Group>
							{/if}
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<UserCreateDialog
	bind:open={createOpen}
	errors={result?.action === 'create' ? result.errors : undefined}
	values={result?.action === 'create' ? result.values : undefined}
/>

<UserEditDialog
	bind:open={editOpen}
	target={activeTarget}
	errors={result?.action === 'update' && result.userId === activeTarget?.id
		? result.errors
		: undefined}
	values={result?.action === 'update' && result.userId === activeTarget?.id
		? result.values
		: undefined}
/>

<UserPasswordDialog
	bind:open={passwordOpen}
	target={activeTarget}
	errors={result?.action === 'resetPassword' && result.userId === activeTarget?.id
		? result.errors
		: undefined}
/>

<UserBanDialog bind:open={banOpen} target={activeTarget} />
<UserDeleteDialog bind:open={deleteOpen} target={activeTarget} />
