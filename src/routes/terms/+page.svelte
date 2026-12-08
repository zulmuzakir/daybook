<script lang="ts">
	import LegalPage, { type LegalSection } from '#lib/components/legal-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const sections = $derived<LegalSection[]>([
		{
			title: m.terms_section_access_title(),
			body: m.terms_section_access_body()
		},
		{
			title: m.terms_section_use_title(),
			body: m.terms_section_use_body()
		},
		{
			title: m.terms_section_security_title(),
			body: m.terms_section_security_body()
		},
		{
			title: m.terms_section_availability_title(),
			body: m.terms_section_availability_body()
		}
	]);
</script>

<LegalPage
	title={m.terms_title()}
	summary={m.terms_summary()}
	{sections}
	otherPage={{ route: '/privacy', label: m.privacy_title() }}
/>
