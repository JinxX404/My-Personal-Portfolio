-- RAG chat: pgvector chunks + question log. Service-role only access;
-- the browser never touches these tables (Netlify function mediates).
begin;
set local search_path = public, extensions;
create extension if not exists vector;

create table if not exists public.rag_chunks (
  id bigint generated always as identity primary key,
  source text not null,            -- project | skill | timeline | profile
  source_id text not null,
  title text not null,
  url text,
  lang text not null default 'en',
  content text not null,
  embedding vector(768) not null,
  updated_at timestamptz not null default now(),
  unique (source, source_id, lang)
);
create index if not exists rag_chunks_embedding_idx
  on public.rag_chunks using hnsw (embedding vector_cosine_ops);

create table if not exists public.rag_questions (
  id bigint generated always as identity primary key,
  question text not null,
  lang text not null default 'en',
  answered boolean not null default false,
  top_similarity real,
  created_at timestamptz not null default now()
);

alter table public.rag_chunks enable row level security;
alter table public.rag_questions enable row level security;
-- No anon/authenticated policies: service role bypasses RLS, nobody else reads.
revoke all on public.rag_chunks, public.rag_questions from anon, authenticated;

create or replace function public.match_rag_chunks(
  query_embedding vector(768), match_count int default 6, match_lang text default 'en')
returns table (source text, source_id text, title text, url text,
               lang text, content text, similarity real)
language sql stable security definer set search_path = public, extensions as $$
  select source, source_id, title, url, lang, content,
         (1 - (embedding <=> query_embedding))::real as similarity
  from public.rag_chunks
  where lang = match_lang
  order by embedding <=> query_embedding
  limit greatest(1, least(match_count, 12));
$$;
revoke all on function public.match_rag_chunks(vector, int, text) from public, anon, authenticated;
grant all on public.rag_chunks, public.rag_questions to service_role;
grant execute on function public.match_rag_chunks(vector, int, text) to service_role;
commit;
