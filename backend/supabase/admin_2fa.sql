-- Run this once in the Supabase SQL Editor to enable admin email OTP login.
create table if not exists public.admin_login_otps (
  email text primary key,
  otp_hash text not null,
  expires_at timestamptz not null
);

create table if not exists public.admin_2fa_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);

create index if not exists admin_2fa_sessions_user_idx
  on public.admin_2fa_sessions (user_id);

alter table public.admin_login_otps enable row level security;
alter table public.admin_2fa_sessions enable row level security;

revoke all on public.admin_login_otps from anon, authenticated;
revoke all on public.admin_2fa_sessions from anon, authenticated;
grant all on public.admin_login_otps to service_role;
grant all on public.admin_2fa_sessions to service_role;
