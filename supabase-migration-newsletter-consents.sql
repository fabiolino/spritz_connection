-- Accord explicite pour recevoir les soirées Spritz Connection (case cochée par un invité
-- d'une soirée privée). Garde la date et l'origine de l'accord (preuve RGPD).
-- Lu et écrit uniquement par le serveur (service_role).
create table if not exists public.newsletter_consents (
  email text primary key,
  source text not null,
  event_id uuid references public.events(id) on delete set null,
  consented_at timestamptz not null default now()
);
alter table public.newsletter_consents enable row level security;
revoke all on public.newsletter_consents from anon, authenticated;
