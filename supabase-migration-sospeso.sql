-- Lo Spritz Sospeso : places déjà payées, laissées à un inconnu.
-- À exécuter AVANT d'ouvrir la fonction dans l'admin. N'ajoute rien aux tables existantes,
-- à part deux déclencheurs sur registrations. Reste fermé tant que sospeso_open n'est pas « oui ».

create table if not exists public.sospesi (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null,                 -- un paiement peut contenir plusieurs places
  source_registration_id uuid,               -- réservation qui contenait la place, s'il y en a une
  venue_id uuid not null references public.venues(id),
  sumup_account text,
  sumup_checkout_id text,
  value numeric not null check (value > 0),
  giver_name text,
  giver_email text,
  signature text,
  message text,
  message_status text not null default 'pending' check (message_status in ('pending', 'ok', 'refused')),
  paid boolean not null default false,
  paid_at timestamptz,
  email_sent_at timestamptz,
  taken_at timestamptz,
  taken_registration_id uuid,
  taken_event_id uuid,
  taken_email text,
  taken_phone text,
  thanks text,
  thanks_status text check (thanks_status in ('pending', 'ok', 'refused')),
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sospesi_purchase_idx on public.sospesi (purchase_id);
create index if not exists sospesi_checkout_idx on public.sospesi (sumup_checkout_id);
create index if not exists sospesi_source_idx on public.sospesi (source_registration_id);
create unique index if not exists sospesi_taken_registration_key on public.sospesi (taken_registration_id);
-- Une seule place offerte par personne
create unique index if not exists sospesi_taken_email_key on public.sospesi (lower(taken_email));
create unique index if not exists sospesi_taken_phone_key on public.sospesi (taken_phone);

-- Accès par le serveur uniquement
alter table public.sospesi enable row level security;
revoke all on public.sospesi from anon, authenticated;
grant all on public.sospesi to service_role;

-- Réservation payée : les places offertes avec elle le sont aussi
create or replace function public.sc_sospeso_paid() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.paid, false) and not coalesce(old.paid, false) then
    update sospesi set paid = true, paid_at = now()
     where source_registration_id = new.id and not paid;
  end if;
  return null;
end $$;

-- Réservation supprimée : les places jamais payées disparaissent, et la place d'un invité
-- redevient disponible sauf si la soirée a déjà commencé (soirée supprimée : disponible aussi)
create or replace function public.sc_sospeso_released() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  delete from sospesi where source_registration_id = old.id and not paid;
  if not exists (select 1 from events e where e.id = old.event_id and e.event_date <= now()) then
    update sospesi
       set taken_at = null, taken_registration_id = null, taken_event_id = null,
           taken_email = null, taken_phone = null, thanks = null, thanks_status = null
     where taken_registration_id = old.id;
  end if;
  return null;
end $$;

revoke all on function public.sc_sospeso_paid() from public, anon, authenticated;
revoke all on function public.sc_sospeso_released() from public, anon, authenticated;

drop trigger if exists sospeso_paid on public.registrations;
create trigger sospeso_paid after update of paid on public.registrations
  for each row execute function public.sc_sospeso_paid();
drop trigger if exists sospeso_released on public.registrations;
create trigger sospeso_released after delete on public.registrations
  for each row execute function public.sc_sospeso_released();

insert into public.app_settings (key, value) values ('sospeso_open', 'non') on conflict (key) do nothing;

-- Retour arrière :
--   drop trigger sospeso_paid on public.registrations; drop trigger sospeso_released on public.registrations;
--   drop function public.sc_sospeso_paid(); drop function public.sc_sospeso_released();
--   delete from public.app_settings where key = 'sospeso_open';  -- garder la table si des places ont été vendues
