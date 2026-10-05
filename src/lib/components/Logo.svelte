<script lang="ts">
	let { size = 40 }: { size?: number } = $props();
</script>

<!-- Three pillars of Swiss pensions; the third (Säule 3a) is highlighted.
     Same line style as the other icons; the tile follows the theme's primary color. -->
<svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Säule 3a">
	<rect width="24" height="24" rx="6.5" fill="var(--color-primary)" />
	<g fill="none" stroke="var(--color-primary-content)" stroke-width="1.7" stroke-linecap="round">
		<path d="M6 7h12M6 17.5h12" />
		<path d="M8.5 9.75v5.5M12 9.75v5.5" opacity=".45" />
		<path d="M15.5 9.75v5.5" />
	</g>
</svg>
