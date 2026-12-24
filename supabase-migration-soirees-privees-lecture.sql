-- Chat, photos et options d'une soirée : lisibles seulement par qui peut voir la soirée.
-- La sous-requête applique les règles de lecture de « events » : rien ne change pour une
-- soirée publique ; pour une soirée privée, seuls les invités, l'organisateur et l'admin lisent.
-- Avant : ces trois tables étaient lisibles par tous, soirées privées comprises.
alter policy "messages are public" on public.messages
  using (exists (select 1 from public.events e where e.id = messages.event_id));
alter policy "event photos are public" on public.event_photos
  using (exists (select 1 from public.events e where e.id = event_photos.event_id));
alter policy "event options are public" on public.event_options
  using (exists (select 1 from public.events e where e.id = event_options.event_id));
