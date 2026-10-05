# CLAUDE.md

Guidance for working in this repository. Read this before changing code: several parts
of the stack are newer than most training data (SvelteKit 3, DiceBear 10, Gemini 3.x), and
a few traps cost real time when they were first hit.

## What this is

A small RAG web app that answers questions about the Swiss pillar 3a ("Säule 3a") using only
the federal ordinance **BVV 3** (SR 831.461.3, "Verordnung über die steuerliche
Abzugsberechtigung für Beiträge an anerkannte Vorsorgeformen"). Every answer cites the
articles it is based on and links to fedlex. German only, one law only, no accounts, no chat
history (each question is answered on its own). The UI says it is not legal advice.

Goals of the project: a complete, deployable RAG pipeline (Postgres + pgvector, SvelteKit
UI, query and feedback logging, retrieval eval) at near-zero cost.

## Commands

```bash
npm run dev        # SvelteKit dev server (http://localhost:5173)
npm run check      # svelte-kit sync + svelte-check (the type check; run after every change)
npm run build      # production build (adapter-vercel); fails without all env vars set
npm run ingest     # fetch BVV 3 from fedlex, chunk, embed, upsert into Supabase
npm run ingest -- --mode=paragraph   # chunk every article by paragraph (for the eval comparison)
npm run ingest -- --refetch          # re-download the XML even if cached in data/raw/
npm run eval       # retrieval eval (scripts/eval.ts — NOT WRITTEN YET, see "Open work")
```

`ingest` and `eval` run with `tsx --env-file=.env`; they read `process.env` directly.

### Windows notes (the dev machine is Windows 11)

- PowerShell blocks `npm.ps1` by default ("Ausführung von Skripts ist deaktiviert"). Use
  `npm.cmd run …` or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **Do not send non-ASCII JSON with curl from Git Bash.** It sends the body in the wrong
  encoding: "für" was stored as "f�r" in `queries`. Test with ASCII questions, from the
  browser, or from a Node script.
- There is no `gh` CLI installed. Pushing works through Git Credential Manager.

## Stack and versions

| Layer | Choice |
|---|---|
| Framework | SvelteKit **3** (Svelte 5 runes, Vite 8), `@sveltejs/adapter-vercel` |
| Styling | Tailwind CSS 4 + daisyUI 5, two custom themes (see UI) |
| Vector store | Supabase Postgres + pgvector, HNSW index, cosine distance |
| Embeddings | `gemini-embedding-001`, `outputDimensionality: 768`, normalized to unit length |
| Generation | `gemini-3.8-flash` (env `GEMINI_GENERATION_MODEL`), thinking level LOW |
| SDKs | `@google/genai` 2.x, `@supabase/supabase-js` 2.x, `@xmldom/xmldom`, `marked` 18 |
| Avatar | DiceBear **10** (`@dicebear/core` + `@dicebear/styles`) |
| Scripts | TypeScript via `tsx` |

## SvelteKit 3 specifics (differ from SvelteKit 2)

- **Config lives in `vite.config.ts`**: the adapter and compiler options are passed to
  `sveltekit({...})`. There is no `svelte.config.js`.
- **`$lib` is replaced by the subpath import `#lib`** (defined in `package.json` `imports`).
  The pattern maps `#lib/*` to `./src/lib/*` **without adding an extension**, so imports must
  include it: `import { db } from '#lib/server/context.ts'`, `import Logo from
  '#lib/components/Logo.svelte'`. Inside `src/lib` itself, relative imports are used
  (`./db`, `../types`) so the same files also work from the `tsx` scripts.
- **Environment variables**: `$env/dynamic/private` and `$env/static/*` are gone. Variables
  are declared in `src/env.ts` with `defineEnvVars` from `@sveltejs/kit/env` and imported as
  named exports from `$app/env/private` (or `$app/env/public`). Missing required variables
  fail `vite dev` and `vite build` with `env_invalid`. When adding a variable, add it to
  `src/env.ts`, `.env.example` and Vercel.
- `src/lib/server/context.ts` is the only place the app reads env vars. It builds the shared
  Supabase client, the Gemini client and the model names. Code shared with the scripts
  (`db.ts`, `embed.ts`, `search.ts`, `generate.ts`, `chunk.ts`) takes clients and config as
  parameters and must not import `$app/*`.
- **After `npm install`/`uninstall`, run `npx svelte-kit sync`.** npm removes the generated
  `node_modules/$app` folder, and svelte-check then fails with "File '$app/tsconfig' not
  found".

### Dev server traps

- **After adding, removing or upgrading a dependency, restart the dev server with
  `npx vite dev --force`.** The prebuilt dependency cache otherwise serves the old version
  (seen as "does not provide an export named 'Style'" after the DiceBear 9 → 10 upgrade).
- **After many hot reloads, server-side rendering can go stale**: the server renders an
  empty body, the client then crashes during hydration (`HierarchyRequestError … appendChild`)
  and the page shows "500 Internal Error". A dev server restart fixes it. If the page shows
  500 but `curl localhost:5173` returns 200, suspect this before suspecting your code.
- New routes or new Tailwind classes sometimes don't show up in the SSR-inlined CSS until
  the dev server restarts.
- Env vars are read at startup. After editing `.env`, restart the dev server.
- Saving `.env` from an editor tab that was opened before another process changed the file
  silently reverts that change (this reverted the model name to a dead model once).

## Data source: fedlex

- BVV 3 ELI: `https://fedlex.data.admin.ch/eli/cc/1985/1778_1778_1778`.
  Public link used in the app: `https://www.fedlex.admin.ch/eli/cc/1985/1778_1778_1778/de`,
  articles have anchors like `#art_3_a` (built by `articleUrl()` in `search.ts`).
- Files are found through the SPARQL endpoint `https://fedlex.data.admin.ch/sparqlendpoint`
  (jolux ontology): consolidation `jolux:isMemberOf` the ELI, `jolux:dateApplicability`,
  expression with language `…/language/DEU`, manifestation with
  `jolux:userFormat <https://fedlex.data.admin.ch/vocabulary/user-format/xml>`. Formats
  available: xml, html, pdf-a, docx. **Use the XML.**
- **There are future-dated consolidations** (one applies from 2027-06-01). The ingest picks
  the newest version with `dateApplicability <= today`. Currently that is 2025-01-01.
- Raw files are cached as `data/raw/bvv3-YYYYMMDD-de.xml` and committed (public law text).
  If fedlex is unreachable, the ingest falls back to the newest cached file.

### XML structure (Akoma Ntoso)

- `<article eId="art_3">` → `<num><b>Art. 3</b></num>`, `<heading>`, then `<paragraph
  eId="art_3/para_1">` with `<num>1</num>` and `<content>`.
- Content holds `<p>` or `<blockList>` with `<listIntroduction>` and `<item>` (`<num>a.
  </num><p>…</p>`).
- **Footnotes are `<authorialNote>` elements, inline anywhere** (even inside `<num>`). They
  are always skipped.
- **Letter suffixes are split**: `<b>Art. 2</b><i>a</i>` must become `Art. 2a`. The parser
  strips whitespace from the number text and re-formats it as `Art. <n><letters>`.
- Headings contain `<br/>`, rendered as a space.
- Repealed items are `…` (e.g. `b. …`); repealed lines and fully repealed articles are dropped.
- BVV 3 has **15 articles** (1, 2, 2a, 3, 3a, 4, 5, 6, 7, 7a, 7b, 8, 8a, 8b, 9). Art. 9 has
  no heading. This is the complete ordinance, not a partial load.

## Ingest pipeline (`scripts/ingest.ts`, `src/lib/server/chunk.ts`)

1. Find the current XML via SPARQL, download it to `data/raw/` unless cached.
2. `parseArticles()` → `{ ref, title, paragraphs[] }`. List items stay on one line
   (`a. die gebundene …`).
3. `chunkArticles(articles, mode)`:
   - `auto` (default): one chunk per article; articles over `MAX_ARTICLE_CHARS` (1,500) are
     split by paragraph with refs like `Art. 3 Abs. 2`. Today only Art. 3 is split
     → **20 chunks**.
   - `article`: never split. `paragraph`: always split (46 chunks).
   - Every chunk starts with a header line `BVV 3, Art. 3 Abs. 2 – Ausrichtung der
     Leistungen` so it stands alone.
4. SHA-256 of the content. Chunks with an unchanged hash for the same `article_ref` are
   skipped (not re-embedded).
5. Embed with task type `RETRIEVAL_DOCUMENT`, batches of 50, 768 dims, normalized.
6. Upsert the document (on `sr_number`), upsert chunks (on `document_id, article_ref`),
   delete chunks whose ref no longer exists. Prints created/updated/skipped/deleted.

A second run must report everything skipped. Switching `--mode` replaces the chunk set
(refs differ, old ones are deleted), so re-run the mode you want live before deploying.

Vectors are sent to Supabase as `JSON.stringify(array)` (pgvector accepts the text form).

## Database (`supabase/schema.sql`)

Tables: `documents`, `chunks` (`embedding vector(768)`, HNSW `vector_cosine_ops`),
`queries` (question, answer, `chunk_ids`, `similarities`, `latency_ms`, `ip_hash`,
`created_at`), `feedback` (one row per query, upsert). RPC `match_chunks(query_embedding,
match_count)` returns `id, article_ref, content, source_url, similarity` with
`similarity = 1 - cosine distance`.

- RLS is enabled on all tables with no policies, and `match_chunks` is revoked from
  `anon`/`authenticated`. **Only the service role key is used, and only on the server.**
  Never expose it or create `PUBLIC_` variables for it.
- The schema has no migrations tooling; it is applied by pasting into the Supabase SQL editor.
  Schema changes need a new SQL snippet for the existing database, not just an edit of
  `schema.sql`.
- HNSW is not needed for ~20 rows; it is kept deliberately because it is the index you would
  use at scale.

## Request flow: `POST /api/ask` (`src/routes/api/ask/+server.ts`)

1. Validate `question` (trimmed, 3–500 chars) → 400.
2. Daily limit: count `queries` rows with the same `ip_hash` in the last 24 h; ≥ 50 → 429.
   `ip_hash = sha256(IP_HASH_SALT + ':' + ip)`. Raw IPs are never stored. Changing the salt
   resets all counts. Locally every request comes from localhost, so test traffic counts
   against one bucket.
3. Embed the question (`RETRIEVAL_QUERY`), call `match_chunks` with `MATCH_COUNT = 5`.
4. If the best similarity is below `SIMILARITY_THRESHOLD = 0.65`, return the fixed
   `NOT_COVERED_ANSWER` **without calling the LLM** and with empty `sources`.
5. Otherwise build the prompt (`buildPrompt()`, German, rules: only the excerpts, cite as
   `[Art. 7]`, say so in one sentence if not covered, answer briefly in the question's
   language, no legal advice) and call Gemini.
6. `filterCitations()` removes citations of articles that were not retrieved. A citation is
   kept if it equals, is broader than (`[Art. 3]` for retrieved `Art. 3 Abs. 2`) or is inside
   (`[Art. 7 Abs. 1 Bst. a]` for retrieved `Art. 7`) a retrieved ref. The model cites more
   precisely than the chunks, so the "inside" case is essential; without it, valid citations
   disappear.
7. Insert into `queries`, return `{ queryId, answer, sources[] }`.

`POST /api/feedback` validates `{ queryId: uuid, helpful: boolean }`, upserts into
`feedback`, returns 204 (404 on an unknown query id via FK error `23503`).

### Threshold data (manual tests, auto chunking)

| Question | Best similarity |
|---|---|
| Kann ich mein 3a-Geld für eine Wohnung beziehen? | 0.735 (Art. 3 Abs. 3) |
| Wie viel darf ich als Angestellter pro Jahr einzahlen? | 0.724 (Art. 7) |
| Wie hoch ist der AHV-Beitragssatz? (out of scope) | 0.662 |
| lohn? (arguably in scope) | 0.622 |
| Was kostet ein GA der SBB? | 0.600 |
| Wie backe ich einen Zopf? | 0.529 |

The gap is narrow; 0.65 is provisional. Off-topic-but-related questions (AHV) land above it
and go to the LLM, which then declines in its own words. Set the final value from the eval.

## Gemini: traps and decisions

- **The API key is currently on the free tier.** Free tier = **20 generation requests per
  day per model** (`generate_content_free_tier_requests`). Billing must be enabled in Google
  AI Studio; the free tier may also not be used for apps serving users in Switzerland.
  Embeddings have a separate quota, so retrieval keeps working when generation is exhausted.
- Error handling in `generateAnswer()`:
  - 429 whose message mentions "quota" → `ModelQuotaError` immediately (retrying a daily
    quota is pointless) → API returns 503 "Kontingent … aufgebraucht".
  - other 429 / 5xx ("high demand", "UNAVAILABLE") → retry after 500 ms and 1500 ms, then
    `ModelUnavailableError` → 503 "Sprachmodell ist gerade überlastet".
  - Don't map quota errors to "overloaded"; that misled the user once.
- `gemini-2.5-flash` returns 404 for new users ("no longer available"). Check available models with
  `GET https://generativelanguage.googleapis.com/v1beta/models` (header `x-goog-api-key`).
- Gemini 3.x Flash thinks by default, which made answers take 6–19 s.
  `thinkingConfig.thinkingLevel = LOW` is set. **`MINIMAL` returns 400 on gemini-3.8-flash.**
- Latency varies a lot with Google's load (1.5–10 s for the same prompt). The 5 s target in
  the spec is not guaranteed. `gemini-3.5-flash-lite` answered in ~0.5 s as a possible
  fallback; `gemini-flash-latest` was overloaded during testing.
- `temperature: 0.1`. The prompt text is part of the spec; change it deliberately.

## UI (`src/routes/+page.svelte`)

One page, chat layout with daisyUI `chat` bubbles. Each question is sent on its own; the
list of turns is only display state.

- **Header**: sticky full-width bar (blur, bottom border) with logo, title "Säule 3a
  Assistent", a "BVV 3 auf fedlex ↗" link and the theme toggle. Content column `max-w-180`.
- **Empty state**: heading, one-line explanation, three example questions as pill buttons
  (plain daisyUI `btn`, no shadow), shown only before the first question.
- **User bubble**: `chat-bubble-primary` (indigo). **Answer bubble**: `bg-base-200` with the
  avatar as `chat-image`.
- **Answer rendering** (`src/lib/markdown.ts`): model output is untrusted. `marked` with a
  renderer that escapes raw HTML, drops images and turns markdown links into plain text.
  Citations `[Art. …]` are then turned into `<a data-source="src-<turn>-<i>">` that open and
  scroll to the matching `<details>` source card. Never render model output with `{@html}`
  without this pipeline. List styles for answers are in `.answer` in `app.css` (no
  typography plugin).
- **Sources**: one `collapse` card per chunk with ref, similarity as a percentage badge, the
  text and an "Auf fedlex öffnen ↗" link.
- **Feedback**: outline thumb icons (inline Lucide paths), "Danke für dein Feedback" after a
  click.
- **Errors**: shown in the answer bubble; 429 → "Tageslimit erreicht".
- **Input**: rounded bordered box (no shadow, indigo border on focus), auto-growing textarea
  (`field-sizing-content`), round send button with arrow icon and spinner while loading.
  Enter sends, Shift+Enter adds a line. Disclaimer line below.

### Design system

- **Themes** (in `src/app.css`, `themes: false` disables the built-in daisyUI themes):
  - `saeule` (light, default): white base, `#0f172a` text, primary indigo `#4f46e5`.
  - `saeule-dark` (`prefersdark: true`): navy `#0b1020` base, primary `#6366f1`, neutral is
    inverted (light).
  - Both: `--depth: 0` (flat, no default shadows), rounded radii, Inter font from Google
    Fonts (`--font-sans`).
- **Theme toggle** (`ThemeToggle.svelte`): daisyUI `swap swap-rotate`, sun/moon. Follows the
  system setting until clicked, then stores `localStorage.theme`. An inline script in
  `src/app.html` applies a stored theme before first paint. All storage access is in
  try/catch.
- **Visual language**: flat, thin borders, no drop shadows (the user removed them
  deliberately), one accent color (indigo). Icons are inline SVG line icons, stroke 2,
  round caps, `currentColor`. No emoji in the UI. Don't add gradients; the user rejected a
  gradient logo and gradient bubbles.
- **Logo** (`Logo.svelte`, `src/lib/assets/favicon.svg`): rounded indigo tile with a line
  drawing of three columns between a beam and a base; the first two columns are faded, the
  third (pillar 3) is solid. The component uses `var(--color-primary)` so it follows the
  theme; the favicon hardcodes `#4f46e5`.
- **Assistant avatar** (`Buddy.svelte`): DiceBear 10 style **Thumbs**, seed `Aneka`, pinned
  `eyesVariant: variant05` (open dot eyes), `mouthVariant: variant04` (gentle smile),
  `animationVariant: slowest` (built-in sway + blink, disabled automatically with
  `prefers-reduced-motion`), `borderRadius: 50`, background `#e0e7ff`, shape `#6366f1`.
  The user explicitly rejected heart eyes (variant01) and the Gemini logo as avatar.

### DiceBear gotchas

- `@dicebear/collection` only exists up to 9.x; installing it pulls **core 9**, whose
  avatars differ from the website playground (which runs **10**). Same seed ≠ same avatar
  across major versions.
- v10 API: `new Avatar(new Style(definition), options)` with definitions from
  `@dicebear/styles/<style>.json`. Option `radius` was renamed to `borderRadius`; colors are
  `<name>Color` (thumbs: `backgroundColor`, `shapeColor`, `eyesColor`, `mouthColor`).
- Seeds are case-sensitive. The playground also applies presets (e.g. "Duotone") that change
  colors.

## Conventions

- TypeScript strict; `npm run check` must report 0 errors and 0 warnings.
- Formatting: tabs, single quotes, Svelte 5 runes (`$state`, `$props`, `$effect`).
- User-facing text is German (Swiss spelling: "ss" not "ß", e.g. "ausschliesslich",
  "Massgebend").
- All keys stay server-side. Nothing from `src/lib/server` may be imported by client code.
- **Commits and PRs: no AI attribution.** Don't add "Co-Authored-By" lines or mention an AI
  assistant in commit messages, PR descriptions or code. Commits are authored as the repo
  owner (`dev-mschuetz`).
- Remote: `https://github.com/dev-mschuetz/pillar3` (private), branch `main`.

## Status and open work

Day 1 (data and backend) is done. Ingest works and is idempotent, `/api/ask` returns correct
citations, and the UI is built.

Open:

1. **Gemini billing** must be enabled by the owner; until then answers fail after 20/day.
2. **`scripts/eval.ts` + `eval/questions.json`**: 15–20 hand-written questions phrased like
   real users, each with expected article refs (check against the actual text), 2–3 out of
   scope (`expected: []`). Report hit@5, MRR and the best similarity of the out-of-scope
   questions. Retrieval only, no LLM. Run with `--mode=auto` and `--mode=paragraph` ingests and
   record both in the README. Then set `SIMILARITY_THRESHOLD` from the numbers. Note that
   `npm run eval` is already wired in `package.json` but the script does not exist yet.
3. **Deploy to Vercel**: import the repo, set all env vars (same `IP_HASH_SALT`), deploy,
   test on a phone. Supabase free projects pause after inactivity; open the app before demos.
4. **README**: what it is, architecture, eval numbers, how to run, "not legal advice". The
   current README is the default SvelteKit text.
5. **Test data in `queries`/`feedback`**: ~16 test rows (curl tests, "hallo", "test", pasted
   error messages). Clear before going live, but only with the owner's approval.
6. Not verified in a real browser: the citation-link click/scroll, the theme toggle click,
   the avatar animation, a true 390 px phone width.

### Possible extensions (discussed, not started)

- **More sources (v1.1)**: BVV 3 alone does not contain CHF amounts (Art. 7 refers to
  "8 Prozent des oberen Grenzbetrages nach Artikel 8 Absatz 1 BVG"). Recommended next step
  after the eval baseline: add BVG Art. 8 and 82 plus the current Grenzbeträge, cite as
  `[BVV 3 Art. 7]` / `[BVG Art. 82]`, and measure hit@5 before and after. The full DBG and
  WEFV were deliberately left out (too broad, riskier answers).
- **Multiple languages**: ingest the official FR/IT texts as separate `documents` rows (unique
  key becomes `(sr_number, language)`), filter `match_chunks` by language, language-neutral
  article keys (`7/1`) with per-language labels (`Abs.` vs `al.`), user-selected language;
  UI via Paraglide JS. Eval and threshold per language.
- Theme toggle with a third "system" state.
