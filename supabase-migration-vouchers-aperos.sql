-- Vouchers libres pour les apéros de La Latteria (jeudis et vendredis), valables un an.
-- À exécuter AVANT d'ouvrir les réservations dans l'admin. Ne modifie aucune table existante.
-- Reste fermé tant que apero_latteria_open n'est pas « oui ».

create table if not exists public.apero_vouchers (
  id uuid primary key default gen_random_uuid(),
  venue_key uuid not null default gen_random_uuid(),  -- lien réservé à La Latteria, jamais montré au client
  venue_id uuid not null references public.venues(id),
  series text not null,                               -- année de création, à Paris : 2027
  seq int not null,                                   -- ordre de réservation dans l'année : 1, 2, 3…
  number text not null unique,                        -- LAT-2027/01
  expires_on date not null,                           -- dernier jour de validité : un an après la création
  people int not null check (people between 1 and 10),
  unit_price numeric not null check (unit_price > 0),
  name text not null,
  email text not null,
  phone text not null,
  pay_method text not null default 'place' check (pay_method in ('place', 'lien')),
  gift boolean not null default false,                 -- offert : payé d'avance par lien, valable une fois le paiement confirmé
  recipient_name text,
  message text,
  gift_ready_sent_at timestamptz,                     -- « ton cadeau est prêt » envoyé à l'acheteur
  paid_at timestamptz,                                -- confirmé par La Latteria
  arrived_people int check (arrived_people between 1 and 20),
  arrived_at timestamptz,                             -- rempli : le voucher a servi
  cancelled_at timestamptz,
  client_email_sent_at timestamptz,
  venue_email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (not gift or (pay_method = 'lien' and recipient_name is not null)),
  unique (venue_id, series, seq)
);
create index if not exists apero_vouchers_email_idx on public.apero_vouchers (email);

-- Numéro attribué par la base : jamais deux fois le même, et un numéro annulé n'est pas réutilisé
create or replace function public.sc_apero_number() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.series := to_char(now() at time zone 'Europe/Paris', 'YYYY');
  new.expires_on := ((now() at time zone 'Europe/Paris')::date + interval '1 year')::date;
  perform pg_advisory_xact_lock(hashtext(new.venue_id::text || new.series));
  select coalesce(max(seq), 0) + 1 into new.seq
    from apero_vouchers where venue_id = new.venue_id and series = new.series;
  new.number := 'LAT-' || new.series || '/' || lpad(new.seq::text, greatest(2, length(new.seq::text)), '0');
  return new;
end $$;
revoke all on function public.sc_apero_number() from public, anon, authenticated;

drop trigger if exists apero_number on public.apero_vouchers;
create trigger apero_number before insert on public.apero_vouchers
  for each row execute function public.sc_apero_number();

-- Accès par le serveur uniquement
alter table public.apero_vouchers enable row level security;
revoke all on public.apero_vouchers from anon, authenticated;
grant all on public.apero_vouchers to service_role;

insert into public.app_settings (key, value) values ('apero_latteria_open', 'non'), ('apero_latteria_lien', '')
  on conflict (key) do nothing;

-- Retour arrière :
--   drop table public.apero_vouchers; drop function public.sc_apero_number();
--   delete from public.app_settings where key in ('apero_latteria_open', 'apero_latteria_lien');
