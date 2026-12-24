-- Colonnes de venues et event_photos lisibles par l'app (rôles anon et authenticated).
-- Le reste est lu uniquement par le serveur (service_role).
-- Une nouvelle colonne publique doit être ajoutée explicitement à ces listes.
revoke select on public.venues from anon, authenticated;
grant select (id, name, description, address, latitude, longitude, capacity, contact_phone, contact_email, photo_url, created_at, payment_info)
  on public.venues to anon, authenticated;

revoke select on public.event_photos from anon, authenticated;
grant select (id, event_id, user_id, photo_url, created_at, media_type)
  on public.event_photos to anon, authenticated;
