-- Règle du 30/12/2026 : une inscription Meet5 est remplacée par l'inscription faite dans l'app,
-- quand celle-ci est payée (déjà le cas) ou quand la personne choisit de payer sur place (nouveau).
create or replace function public.sc_merge_external_on_payment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  full_name text;
  tokens text[];
  cand record;
  n int;
  onsite boolean;
begin
  if NEW.external_ref is not null or NEW.event_id is null then return NEW; end if;
  onsite := TG_OP = 'INSERT' and coalesce(NEW.external, false) and NEW.option = 'sur-place';
  if not (coalesce(NEW.paid,false) or onsite) then return NEW; end if;
  if TG_OP = 'UPDATE' and coalesce(OLD.paid,false) then return NEW; end if;

  full_name := NEW.guest_name;
  if full_name is null and NEW.user_id is not null then
    select name into full_name from profiles where id = NEW.user_id;
  end if;
  tokens := string_to_array(trim(sc_norm(full_name)), ' ');
  if tokens is null or array_length(tokens,1) is null then return NEW; end if;

  select count(*) into n from registrations r
   where r.event_id = NEW.event_id and r.id <> NEW.id
     and r.external_ref is not null and r.user_id is null and not coalesce(r.paid,false)
     and split_part(trim(sc_norm(r.guest_name)),' ',1) = any(tokens);
  if n <> 1 then return NEW; end if;

  select r.id, r.external_ref, r.quantity, r.paid, r.external into cand from registrations r
   where r.event_id = NEW.event_id and r.id <> NEW.id
     and r.external_ref is not null and r.user_id is null and not coalesce(r.paid,false)
     and split_part(trim(sc_norm(r.guest_name)),' ',1) = any(tokens)
   limit 1;

  delete from registration_options where registration_id = cand.id;
  delete from registrations where id = cand.id;
  if cand.external then
    update events set taken = greatest(0, coalesce(taken,0) - coalesce(cand.quantity,1)) where id = NEW.event_id;
  end if;
  update external_imports set registration_id = NEW.id where registration_id = cand.id;
  NEW.external_ref := cand.external_ref;
  return NEW;
end $function$;

-- À LANCER JUSTE APRÈS LA MISE EN LIGNE DU CODE (à part) : les inscrits Meet5 des soirées payantes
-- à venir, hors Réveillon, passent « en attente ». Rien n'est supprimé, leurs places ne sont plus comptées.
-- with moved as (
--   update registrations r set external = false
--     from events e
--    where e.id = r.event_id and e.event_date >= '2027-01-02' and not e.is_free
--      and r.source = 'Autre application' and r.option = 'manuel' and r.external and not coalesce(r.paid,false)
--      and r.guest_email is null
--   returning r.event_id, coalesce(r.quantity,1) q
-- ), t as (select event_id, sum(q)::int q from moved group by 1)
-- update events e set taken = greatest(0, coalesce(e.taken,0) - t.q) from t where e.id = t.event_id;
