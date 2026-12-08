<script lang="ts">
	import LegalPage, { type LegalSection } from '#lib/components/legal-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const sections = $derived<LegalSection[]>([
		{
			title: m.privacy_section_google_title(),
			body: m.privacy_section_google_body()
		},
		{
			title: m.privacy_section_data_title(),
			body: m.privacy_section_data_body()
		},
		{
			title: m.privacy_section_sharing_title(),
			body: m.privacy_section_sharing_body()
		},
		{
			title: m.privacy_section_control_title(),
			body: m.privacy_section_control_body()
		}
	]);
</script>

<LegalPage
	title={m.privacy_title()}
	summary={m.privacy_summary()}
	{sections}
	otherPage={{ route: '/terms', label: m.terms_title() }}
/>
