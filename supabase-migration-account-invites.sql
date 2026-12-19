-- 19/12/2026 : invitation à activer son compte + rattachement automatique des inscriptions passées
-- (appliqué en production via Supabase le 19/12/2026)
create table if not exists public.account_invites (
  email text primary key,
  sent_at timestamptz not null default now()
);
alter table public.account_invites enable row level security;
revoke all on public.account_invites from anon, authenticated;

create or replace function public.link_registrations_to_new_profile()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.email is not null then
    update public.registrations set user_id = new.id
     where user_id is null and lower(trim(guest_email)) = lower(trim(new.email));
  end if;
  return new;
end;
$$;

drop trigger if exists link_registrations_on_profile on public.profiles;
create trigger link_registrations_on_profile after insert on public.profiles
  for each row execute function public.link_registrations_to_new_profile();
