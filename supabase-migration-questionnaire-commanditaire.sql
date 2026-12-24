-- Questionnaire de satisfaction du commanditaire d'une soirée privée (entreprise, particulier).
-- Un lien privé par soirée (/commanditaire/<token>) ; lu et écrit uniquement par le serveur.
create table if not exists public.event_client_feedback (
  event_id uuid primary key references public.events(id) on delete cascade,
  token text not null unique,
  answers jsonb,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.event_client_feedback enable row level security;
revoke all on public.event_client_feedback from anon, authenticated;
