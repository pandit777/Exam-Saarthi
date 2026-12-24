-- Run once in the Supabase SQL Editor to enable the Exam Saarthi Paper Assistant inbox.
create table if not exists public.assistant_questions (
  id uuid primary key default gen_random_uuid(),
  question_text text,
  attachment_path text,
  attachment_name text,
  attachment_content_type text,
  assistant_reply text not null,
  intent text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 days'),
  constraint assistant_questions_has_input check (
    coalesce(length(trim(question_text)), 0) > 0
    or attachment_path is not null
  )
);

create index if not exists assistant_questions_expires_at_idx
  on public.assistant_questions (expires_at);

alter table public.assistant_questions enable row level security;
revoke all on public.assistant_questions from anon, authenticated;
grant all on public.assistant_questions to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'exam-saarthi-assistant-uploads',
  'exam-saarthi-assistant-uploads',
  false,
  5242880,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
