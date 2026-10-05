create extension if not exists vector;

create table documents (
  id          uuid primary key default gen_random_uuid(),
  sr_number   text not null unique,        -- '831.461.3'
  title       text not null,
  source_url  text not null,
  language    text not null default 'de',
  fetched_at  timestamptz not null default now()
);

create table chunks (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references documents(id) on delete cascade,
  article_ref  text not null,              -- 'Art. 3 Abs. 2'
  content      text not null,
  content_hash text not null,
  embedding    vector(768) not null,
  unique (document_id, article_ref)
);

create index on chunks using hnsw (embedding vector_cosine_ops);

create table queries (
  id           uuid primary key default gen_random_uuid(),
  question     text not null,
  answer       text not null,
  chunk_ids    uuid[] not null,
  similarities real[] not null,
  latency_ms   int,
  ip_hash      text,
  created_at   timestamptz not null default now()
);

create index on queries (ip_hash, created_at);

create table feedback (
  query_id    uuid primary key references queries(id) on delete cascade,
  helpful     boolean not null,
  created_at  timestamptz not null default now()
);

create or replace function match_chunks(query_embedding vector(768), match_count int default 5)
returns table (id uuid, article_ref text, content text, source_url text, similarity float)
language sql stable as $$
  select c.id, c.article_ref, c.content, d.source_url,
         1 - (c.embedding <=> query_embedding) as similarity
  from chunks c join documents d on d.id = c.document_id
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- No public access: the app uses the service role key on the server only.
alter table documents enable row level security;
alter table chunks    enable row level security;
alter table queries   enable row level security;
alter table feedback  enable row level security;

-- match_chunks is security invoker; also keep it off the public API roles.
revoke execute on function match_chunks(vector, int) from public, anon, authenticated;
