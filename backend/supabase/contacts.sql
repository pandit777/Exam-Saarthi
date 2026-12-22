-- Run this once in the Supabase SQL Editor to enable contact queries and user notifications.
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  university text not null,
  course text,
  message text not null,
  status text not null default 'new',
  response text,
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.contacts
  add column if not exists response text,
  add column if not exists responded_at timestamptz;

create index if not exists contacts_status_created_at_idx
  on public.contacts (status, created_at desc);

alter table public.contacts enable row level security;
revoke all on public.contacts from anon, authenticated;
grant insert on public.contacts to anon;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'contacts'
      and policyname = 'Allow public contact submissions'
  ) then
    create policy "Allow public contact submissions"
      on public.contacts
      for insert
      to anon
      with check (
        status = 'new'
        and response is null
        and responded_at is null
      );
  end if;
end
$$;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  email_sent boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_at_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant all on public.notifications to service_role;
