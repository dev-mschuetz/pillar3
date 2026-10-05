<script lang="ts" module>
	import { Avatar, Style } from '@dicebear/core';
	import thumbs from '@dicebear/styles/thumbs.json';

	// DiceBear 10, same as https://www.dicebear.com/playground (style "Thumbs").
	// Fixed seed and face so the assistant always looks the same; seeds are case-sensitive.
	const src = new Avatar(new Style(thumbs), {
		seed: 'Aneka',
		eyesVariant: ['variant05'], // open dot eyes
		mouthVariant: ['variant04'], // gentle smile
		animationVariant: ['slowest'], // gentle sway + blink; off with prefers-reduced-motion
		borderRadius: 50,
		backgroundColor: ['#e0e7ff'],
		shapeColor: ['#6366f1']
	}).toDataUri();
</script>

<script lang="ts">
	let { size = 36 }: { size?: number } = $props();
</script>

<img {src} width={size} height={size} alt="Assistent" class="rounded-full" />
