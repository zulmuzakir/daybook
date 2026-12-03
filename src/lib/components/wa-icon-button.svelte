<script lang="ts">
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import WhatsappIcon from '#lib/components/whatsapp-icon.svelte';

	import { cn } from '#lib/utils.js';

	let {
		href,
		type = 'button',
		label,
		text,
		filled = false,
		disabled = false,
		external = true,
		class: className
	}: {
		href?: string;
		type?: 'button' | 'submit';
		/** Accessible name: says what the tap does. */
		label: string;
		/** Visible label ("Kirim") from md up. With it the button is a green outline with a speech
		 *  bubble (the queue's send button); without it, an icon-only WhatsApp glyph. */
		text?: string;
		/** Solid green, for the selected row. */
		filled?: boolean;
		/** While the send is being logged, a second tap neither reopens WhatsApp nor logs again. */
		disabled?: boolean;
		/** `false` for an in-app link (Ringkasan opens the queue on that customer). */
		external?: boolean;
		class?: string;
	} = $props();
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass already-resolved hrefs -->

<svelte:element
	this={href ? 'a' : 'button'}
	href={disabled ? undefined : href}
	type={href ? undefined : type}
	disabled={!href && disabled ? true : undefined}
	role={href && disabled ? 'link' : undefined}
	tabindex={href && disabled ? -1 : undefined}
	aria-disabled={disabled || undefined}
	target={href && external ? '_blank' : undefined}
	rel={href && external ? 'noopener' : undefined}
	aria-label={label}
	class={cn(
		'inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-lg border transition-[color,background-color,border-color,scale] duration-(--motion-fast) outline-none focus-visible:ring-3 focus-visible:ring-ring active:scale-95 aria-disabled:opacity-45 aria-disabled:active:scale-100',
		text
			? filled
				? 'border-whatsapp bg-whatsapp text-whatsapp-foreground hover:bg-[color-mix(in_oklch,var(--whatsapp),var(--foreground)_18%)]'
				: 'border-whatsapp-text bg-card text-whatsapp-text hover:bg-[color-mix(in_oklch,var(--whatsapp)_8%,var(--card))]'
			: 'border-input bg-card text-whatsapp-text hover:bg-muted desk:size-10',
		text && 'md:w-[100px] md:text-sm md:font-semibold',
		className
	)}
>
	{#if text}
		<MessageCircle class="size-[18px]" aria-hidden="true" />
		<span class="hidden md:inline" aria-hidden="true">{text}</span>
	{:else}
		<WhatsappIcon class="size-[17px]" />
	{/if}
</svelte:element>
