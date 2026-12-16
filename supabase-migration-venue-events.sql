-- Formule « l'app seule » : un lieu partenaire crée et gère lui-même ses soirées
-- depuis son espace /lieu/<code>. Ces soirées sont marquées venue_managed : le lieu
-- y confirme lui-même les paiements reçus sur son lien SumUp (réservation tenue 24 h).
alter table public.events add column if not exists venue_managed boolean not null default false;
