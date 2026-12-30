-- Espace des lieux sur le site (lecture seule des inscrits) : codes de connexion et sessions.
-- Rien n'est gardé en clair ; tables lues et écrites uniquement par le serveur.
create table if not exists public.venue_login_codes (
  id uuid primary key,
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists venue_login_codes_email_idx on public.venue_login_codes (email, created_at desc);
alter table public.venue_login_codes enable row level security;
revoke all on public.venue_login_codes from anon, authenticated;

create table if not exists public.venue_sessions (
  token_hash text primary key,
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.venue_sessions enable row level security;
revoke all on public.venue_sessions from anon, authenticated;

-- À lancer SEULEMENT quand le formulaire annonce que le lieu reçoit l'email (PR 23 en ligne) :
-- insert into public.app_settings (key, value) values ('venue_email_since', now()::text) on conflict (key) do nothing;

-- Ouvrir l'espace à un lieu (identifiants séparés par des virgules ; absent = fermé à tous) :
-- insert into public.app_settings (key, value) values ('venue_list_open', '<id du lieu>') on conflict (key) do update set value = excluded.value;
