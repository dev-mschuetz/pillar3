<script lang="ts">
	import { tick } from 'svelte';
	import type { AskResponse } from '#lib/types.ts';
	import { renderAnswer } from '#lib/markdown.ts';
	import Logo from '#lib/components/Logo.svelte';
	import Buddy from '#lib/components/Buddy.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';

	type Turn = {
		id: number;
		question: string;
		result?: AskResponse;
		error?: string;
		feedback?: 'sent' | 'failed';
	};

	const examples = [
		'Wie viel darf ich als Angestellter pro Jahr einzahlen?',
		'Kann ich mein 3a-Geld für eine Wohnung beziehen?',
		'Wann darf ich mir das 3a-Guthaben auszahlen lassen?'
	];

	let turns = $state<Turn[]>([]);
	let input = $state('');
	let loading = $state(false);
	let nextId = 0;

	async function ask(question: string) {
		question = question.trim();
		if (question.length < 3 || loading) return;
		input = '';
		loading = true;
		const turn: Turn = { id: nextId++, question };
		turns.push(turn);
		const t = turns[turns.length - 1];
		await scrollToBottom();
		try {
			const res = await fetch('/api/ask', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ question })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => null);
				t.error =
					res.status === 429
						? 'Tageslimit erreicht. Bitte morgen wieder versuchen.'
						: (body?.message ?? `Fehler ${res.status}`);
			} else {
				t.result = await res.json();
			}
		} catch {
			t.error = 'Keine Verbindung zum Server.';
		} finally {
			loading = false;
			await scrollToBottom();
		}
	}

	async function sendFeedback(t: Turn, helpful: boolean) {
		if (!t.result) return;
		const res = await fetch('/api/feedback', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ queryId: t.result.queryId, helpful })
		}).catch(() => null);
		t.feedback = res?.ok ? 'sent' : 'failed';
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			ask(input);
		}
	}

	// Citation links open and scroll to their source card.
	function onAnswerClick(e: MouseEvent) {
		const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-source]');
		if (!a) return;
		e.preventDefault();
		const card = document.getElementById(a.dataset.source!);
		if (card instanceof HTMLDetailsElement) card.open = true;
		card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	async function scrollToBottom() {
		await tick();
		window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
	}
</script>

{#snippet avatar()}
	<div class="chat-image">
		<Buddy size={36} />
	</div>
{/snippet}

<div class="flex min-h-dvh flex-col">
<header class="border-base-300/70 bg-base-100/75 sticky top-0 z-20 border-b backdrop-blur-md">
	<div class="mx-auto flex h-14 w-full max-w-180 items-center gap-2.5 px-4">
		<Logo size={28} />
		<h1 class="text-[15px] font-semibold tracking-tight">Säule 3a Assistent</h1>
		<a
			class="text-base-content/60 hover:text-primary ml-auto rounded-full px-3 py-1 text-xs font-medium transition-colors"
			href="https://www.fedlex.admin.ch/eli/cc/1985/1778_1778_1778/de"
			target="_blank"
			rel="noopener"
		>
			BVV 3 auf fedlex ↗
		</a>
		<ThemeToggle />
	</div>
</header>

<div class="mx-auto flex w-full max-w-180 flex-1 flex-col overflow-x-clip px-4">
	<main class="flex-1 space-y-5 pt-6 pb-6">
		{#if turns.length === 0}
			<section class="pt-14 text-center">
				<h2 class="text-2xl font-semibold tracking-tight">Was möchtest du zur Säule 3a wissen?</h2>
				<p class="text-base-content/60 mx-auto mt-2 max-w-md text-sm">
					Jede Antwort stützt sich nur auf die Verordnung BVV 3 und verlinkt die zitierten Artikel auf fedlex.
				</p>
				<div class="mt-8 flex flex-col items-center gap-2">
					{#each examples as q (q)}
						<button
							class="btn btn-sm h-auto min-h-9 max-w-full whitespace-normal rounded-full border-base-300 bg-base-100 py-2 font-normal hover:border-primary hover:text-primary"
							onclick={() => ask(q)}
						>
							{q}
						</button>
					{/each}
				</div>
			</section>
		{/if}

		{#each turns as t (t.id)}
			<div class="chat chat-end">
				<div class="chat-bubble chat-bubble-primary whitespace-pre-wrap">{t.question}</div>
			</div>

			<div class="chat chat-start">
				{@render avatar()}
				{#if t.error}
					<div role="alert" class="chat-bubble bg-error/10 text-error">{t.error}</div>
				{:else if !t.result}
					<div class="chat-bubble bg-base-200"><span class="loading loading-dots loading-sm opacity-60"></span></div>
				{:else}
					{@const prefix = `src-${t.id}`}
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
					<div class="chat-bubble answer bg-base-200 max-w-[90%] leading-relaxed" onclick={onAnswerClick}>
						{@html renderAnswer(t.result.answer, t.result.sources, prefix)}
					</div>
					<div class="chat-footer text-base-content/60 mt-1 flex items-center gap-1">
						{#if t.feedback === 'sent'}
							<span class="text-xs">Danke für dein Feedback</span>
						{:else}
							<span class="text-xs">Hilfreich?</span>
							<button class="btn btn-ghost btn-xs btn-circle hover:text-primary" aria-label="Hilfreich" title="Hilfreich" onclick={() => sendFeedback(t, true)}>
								<svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12" /><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /></svg>
							</button>
							<button class="btn btn-ghost btn-xs btn-circle hover:text-primary" aria-label="Nicht hilfreich" title="Nicht hilfreich" onclick={() => sendFeedback(t, false)}>
								<svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2" /><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" /></svg>
							</button>
							{#if t.feedback === 'failed'}<span class="text-error text-xs">Nicht gespeichert</span>{/if}
						{/if}
					</div>
				{/if}
			</div>

			{#if t.result?.sources.length}
				<div class="ml-12 space-y-1.5">
					<p class="text-base-content/50 text-xs font-medium tracking-wide uppercase">Quellen</p>
					{#each t.result.sources as s, i (s.articleRef)}
						<details id="{`src-${t.id}`}-{i}" class="collapse-arrow border-base-300 bg-base-100 collapse border">
							<summary class="collapse-title min-h-0 py-2.5 text-sm">
								<span class="font-medium">{s.articleRef}</span>
								<span class="badge badge-ghost badge-sm ml-2">{Math.round(s.similarity * 100)}%</span>
							</summary>
							<div class="collapse-content text-sm">
								<p class="text-base-content/80 whitespace-pre-line">{s.content}</p>
								<a class="link link-primary mt-3 inline-block text-xs font-medium" href={s.url} target="_blank" rel="noopener">
									Auf fedlex öffnen ↗
								</a>
							</div>
						</details>
					{/each}
				</div>
			{/if}
		{/each}
	</main>

	<div class="sticky bottom-0 bg-linear-to-t from-base-100 from-70% to-transparent pt-4 pb-4">
		<form
			class="border-base-300 bg-base-100 focus-within:border-primary flex items-end gap-2 rounded-3xl border p-2 pl-4 transition-colors"
			onsubmit={(e) => {
				e.preventDefault();
				ask(input);
			}}
		>
			<textarea
				class="field-sizing-content max-h-40 min-h-6 flex-1 resize-none self-center bg-transparent py-1.5 outline-none"
				rows="1"
				maxlength="500"
				placeholder="Frage zur Säule 3a stellen…"
				aria-label="Frage"
				bind:value={input}
				onkeydown={onKeydown}
			></textarea>
			<button
				class="btn btn-primary btn-circle"
				aria-label="Frage stellen"
				title="Frage stellen"
				disabled={loading || input.trim().length < 3}
			>
				{#if loading}
					<span class="loading loading-spinner loading-sm"></span>
				{:else}
					<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
				{/if}
			</button>
		</form>
		<p class="text-base-content/45 mt-2 text-center text-xs">
			Keine Rechtsberatung. Massgebend ist der amtliche Text auf fedlex.
		</p>
	</div>
</div>
</div>
