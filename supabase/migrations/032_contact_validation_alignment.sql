-- 032: align contact_submissions checks with client + server validation.
-- name 2-100, email <=254, phone <=30, subject 1-200, message 10-5000.
-- NOT VALID: pre-existing rows cannot block; every new insert/update is
-- checked. Safe to run twice. Apply after deploying matching code.
begin;
alter table public.contact_submissions drop constraint if exists contact_submissions_name_len;
alter table public.contact_submissions add constraint contact_submissions_name_len
  check (char_length(btrim(name)) between 2 and 100) not valid;
alter table public.contact_submissions drop constraint if exists contact_submissions_email_len;
alter table public.contact_submissions add constraint contact_submissions_email_len
  check (char_length(email) between 3 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') not valid;
alter table public.contact_submissions drop constraint if exists contact_submissions_phone_len;
alter table public.contact_submissions add constraint contact_submissions_phone_len
  check (phone is null or char_length(phone) <= 30) not valid;
alter table public.contact_submissions drop constraint if exists contact_submissions_subject_len;
alter table public.contact_submissions add constraint contact_submissions_subject_len
  check (char_length(btrim(subject)) between 1 and 200) not valid;
alter table public.contact_submissions drop constraint if exists contact_submissions_message_len;
alter table public.contact_submissions add constraint contact_submissions_message_len
  check (char_length(btrim(message)) between 10 and 5000) not valid;
commit;
