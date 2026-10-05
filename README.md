# Säule 3a Assistent

A small RAG app that answers questions about the Swiss pillar 3a, grounded **only** in the
federal ordinance [BVV 3](https://www.fedlex.admin.ch/eli/cc/1985/1778_1778_1778/de). Every
answer cites the articles it is based on and links to the official text on fedlex.

> **Context:** a 2-hour challenge to myself: build a working RAG app in limited time. The goals
> were speed, picking the right features, and learning how retrieval-augmented generation works
> end to end, from fetching a legal text to a vector database to a cited answer in a chat UI.
> To achieve this, Claude Opus 5.5 was used top-to-bottom.

## How it works

```mermaid
flowchart TB
    subgraph ingest["① Ingest · once, locally"]
        F["fedlex<br/>BVV 3 as XML"] --> C["Parse + chunk<br/>15 articles → 20 chunks"]
        C --> E1["Embed<br/>768-dim vectors,<br/>only changed chunks"]
    end

    E1 --> DB[("Supabase Postgres<br/>pgvector · HNSW")]

    subgraph ask["② Ask · every question"]
        Q["Question"] --> S["Embed + find top 5<br/>by cosine similarity"]
        S --> T{"Best match<br/>≥ 0.65?"}
        T -- yes --> G["Gemini Flash answers<br/>only from the excerpts"]
        G --> V["Keep only citations<br/>that were retrieved"]
        T -- no --> N["'Not covered by BVV 3'<br/>no LLM call"]
    end

    DB <--> S
    V --> UI["Chat UI<br/>answer + linked sources"]
    N --> UI
    UI -. "logs + feedback" .-> DB
```

1. **Ingest:** the ordinance is fetched from fedlex, split into self-contained chunks and
   turned into vectors. Re-running only re-embeds chunks whose text changed.
2. **Retrieve:** the question becomes a vector too; Postgres returns the 5 closest chunks.
3. **Guard:** if nothing is similar enough, the app says so instead of asking the model.
4. **Generate:** the model answers from those excerpts only and must cite them, e.g. `[Art. 7]`.
   Citations of articles that weren't retrieved are removed, so every link points to real text.

## Stack

| | |
|---|---|
| App | SvelteKit 3, Tailwind 4, daisyUI 5 |
| Vector store | Supabase Postgres + pgvector (HNSW, cosine) |
| Embeddings | `gemini-embedding-001`, 768 dims, normalized |
| Generation | Gemini Flash |
| Source | BVV 3 (SR 831.461.3), Akoma Ntoso XML from fedlex |

## What I learned

- **Chunking is the real design work.** Legal text has a natural structure (articles,
  paragraphs); keeping it beats fixed-size splitting, and a header line per chunk makes each
  one understandable on its own.
- **Similarity scores need a threshold.** In-scope questions scored ~0.72, off-topic ones
  0.53–0.66, so a cut-off around 0.65 catches nonsense before it costs an LLM call.
- **Never trust model citations blindly.** The model cites more precisely than the chunks, 
  so the citation check has to understand that hierarchy.
- **Small corpus, big gaps.** BVV 3 has only 15 articles and refers to other laws for the
  actual CHF amounts. Good retrieval can't answer what isn't in the source.

## Run it

```bash
npm install
cp .env.example .env          # Gemini key, Supabase URL + service role key, IP hash salt
# run supabase/schema.sql in the Supabase SQL editor
npm run ingest                # fetch, chunk, embed, store
npm run dev                   # http://localhost:5173
```

---

Not legal advice. The official text on fedlex is authoritative.
