<script lang="ts">
	import '../app.css';
	import favicon from '$lib/assets/favicon.svg';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no, viewport-fit=cover">
</svelte:head>

{@render children?.()}

<style>
	:global(html, body) {
	  background-color: #121212; /* charcoal */
	  color: #fff;               /* optional: make default text light */
	}
	:global(body) { margin: 0; }
</style>