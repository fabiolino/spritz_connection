-- Liste des no-shows : à passer AVANT de mettre le code en ligne (ajout seul, rien n'est modifié).
-- arrived_count : personnes réellement arrivées sur une réservation de plusieurs places.
-- Vide = tout le groupe est entré dès que checked_in_at est rempli (cas de toutes les entrées déjà validées).
alter table public.registrations add column if not exists arrived_count integer check (arrived_count > 0);
