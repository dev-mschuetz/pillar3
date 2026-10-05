<script lang="ts">
	const LIGHT = 'saeule';
	const DARK = 'saeule-dark';

	let dark = $state(false);

	// Without a saved choice, follow the system setting (also when it changes).
	$effect(() => {
		const media = window.matchMedia('(prefers-color-scheme: dark)');
		const saved = read();
		dark = saved ? saved === DARK : media.matches;
		const onChange = (e: MediaQueryListEvent) => {
			if (!read()) dark = e.matches;
		};
		media.addEventListener('change', onChange);
		return () => media.removeEventListener('change', onChange);
	});

	function toggle() {
		dark = !dark;
		const theme = dark ? DARK : LIGHT;
		document.documentElement.dataset.theme = theme;
		try {
			localStorage.setItem('theme', theme);
		} catch {}
	}

	function read(): string | null {
		try {
			return localStorage.getItem('theme');
		} catch {
			return null;
		}
	}
</script>

<label class="swap swap-rotate btn btn-ghost btn-circle btn-sm" title={dark ? 'Helles Design' : 'Dunkles Design'}>
	<input type="checkbox" checked={dark} onchange={toggle} aria-label="Dunkles Design" />
	<!-- sun: shown in light mode -->
	<svg class="swap-off size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
		<circle cx="12" cy="12" r="4" />
		<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
	</svg>
	<!-- moon: shown in dark mode -->
	<svg class="swap-on size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
		<path d="M20.99 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.78 9.79z" />
	</svg>
</label>
