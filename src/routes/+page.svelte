<script lang="ts" context="module">
	export const ssr = false;
	export const csr = true;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import SlotMachine from '$lib/components/SlotMachine.svelte';
	import '$app/forms';

	// This ensures the component is only rendered on the client side
	let isBrowser = false;

	onMount(() => {
		isBrowser = true;
	});
</script>

{#if isBrowser}
	<SlotMachine initialBalance={1000} />
{/if}
