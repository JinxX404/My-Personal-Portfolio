-- 023: replies sent from the admin dashboard.
begin;
create table if not exists public.contact_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.contact_submissions(id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  sent_to text not null,
  resend_id text,
  created_at timestamptz not null default now()
);
create index if not exists contact_replies_message_idx on public.contact_replies(message_id, created_at);
alter table public.contact_replies enable row level security;
drop policy if exists "Admins can view contact replies" on public.contact_replies;
create policy "Admins can view contact replies" on public.contact_replies
  for select to authenticated using (public.is_admin());
revoke all on public.contact_replies from anon;
grant select on public.contact_replies to authenticated;
-- 'replied' joins the message lifecycle.
alter table public.contact_submissions drop constraint if exists contact_submissions_status_check;
alter table public.contact_submissions add constraint contact_submissions_status_check
  check (status is not null and status in ('new','read','replied','archived')) not valid;
commit;
-- Rich inbox: delivery status + internal notes (admin-only via RLS on submissions).
alter table public.contact_replies add column if not exists status text not null default 'sent' check (status in ('sent','failed'));
alter table public.contact_replies add column if not exists error text;
alter table public.contact_submissions add column if not exists internal_note text check (internal_note is null or char_length(internal_note) <= 2000);
