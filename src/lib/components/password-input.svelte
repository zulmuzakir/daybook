<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		id,
		name,
		value = $bindable(''),
		autocomplete,
		required = false,
		maxlength = 128,
		placeholder,
		'aria-invalid': ariaInvalid,
		'aria-describedby': ariaDescribedby,
		class: className
	}: {
		id: string;
		name: string;
		value?: string;
		autocomplete?: HTMLInputAttributes['autocomplete'];
		required?: boolean;
		maxlength?: number;
		placeholder?: string;
		'aria-invalid'?: 'true' | undefined;
		'aria-describedby'?: string | undefined;
		class?: string;
	} = $props();

	let visible = $state(false);
</script>

<InputGroup.Root class={className}>
	<InputGroup.Input
		{id}
		{name}
		type={visible ? 'text' : 'password'}
		bind:value
		{autocomplete}
		{required}
		{maxlength}
		{placeholder}
		aria-invalid={ariaInvalid}
		aria-describedby={ariaDescribedby}
		class="text-base desk:text-[15px]"
	/>
	<InputGroup.Addon align="inline-end">
		<InputGroup.Button
			size="icon-sm"
			aria-label={visible ? m.password_hide() : m.password_show()}
			aria-pressed={visible}
			onclick={() => (visible = !visible)}
		>
			{#if visible}
				<EyeOff aria-hidden="true" />
			{:else}
				<Eye aria-hidden="true" />
			{/if}
		</InputGroup.Button>
	</InputGroup.Addon>
</InputGroup.Root>
