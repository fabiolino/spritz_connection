-- Coordonnées à l'inscription : à passer AVANT de mettre le code en ligne.
-- mobile : numéro de qui accepte d'être invité aussi par SMS ou WhatsApp (vide = email seulement).
alter table public.newsletter_consents add column if not exists mobile text;
-- « arrivee » : coordonnées laissées à l'entrée de la soirée (page /arrivee/<soirée>).
alter table public.event_contacts drop constraint if exists event_contacts_source_check;
alter table public.event_contacts add constraint event_contacts_source_check check (source in ('photos', 'table', 'arrivee'));
