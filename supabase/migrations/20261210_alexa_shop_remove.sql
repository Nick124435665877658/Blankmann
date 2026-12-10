-- 0.3.66 (Nick, 10.12.2026): Alexa kann etwas von der Einkaufsliste streichen („streich Milch von der Einkaufsliste“).
-- Neu: alexa_shop_items (offene Einträge der aktuellen Liste lesen) und alexa_shop_remove (Einträge löschen).
-- Geändert: alexa_undo legt gestrichene Einkaufslisten-Einträge wieder an.
-- Gleiches Sicherheitsmodell wie bisher (verbundene Alexa-Kennung, nur eigener Haushalt). Nicht-destruktiv am Schema.

create function public.alexa_shop_items(p_user text, p_app text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.alexa_links;
  v_list uuid;
begin
  v_link := private.alexa_link(p_user, p_app);
  select id into v_list from public.shopping_lists where household_id = v_link.household_id and status = 'open' order by created_at desc limit 1;
  if v_list is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'quantity', s.quantity, 'unit', s.unit) order by s.created_at)
    from public.shopping_list_items s where s.shopping_list_id = v_list and s.household_id = v_link.household_id and not s.checked), '[]'::jsonb);
end $$;

create function public.alexa_shop_remove(p_user text, p_app text, p_label text, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.alexa_links;
  v_rows jsonb := '[]'::jsonb;
  v_item public.shopping_list_items;
begin
  v_link := private.alexa_link(p_user, p_app);
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 20 then raise exception 'Ungültige Änderung'; end if;
  for v_item in select * from public.shopping_list_items where id = any(p_ids) and household_id = v_link.household_id for update loop
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', v_item.id, 'shopping', true, 'deleted', true, 'before', to_jsonb(v_item)));
    delete from public.shopping_list_items where id = v_item.id;
  end loop;
  if jsonb_array_length(v_rows) = 0 then raise exception 'Eintrag nicht gefunden'; end if;
  insert into public.alexa_changes(household_id, link_id, label, rows)
    values (v_link.household_id, v_link.id, left(coalesce(nullif(p_label, ''), 'Von der Einkaufsliste gestrichen'), 120), v_rows);
  delete from public.alexa_changes where household_id = v_link.household_id and created_at < now() - interval '30 days';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.alexa_undo(p_user text, p_app text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.alexa_links;
  v_change public.alexa_changes;
  v_food uuid;
  r jsonb;
begin
  v_link := private.alexa_link(p_user, p_app);
  select * into v_change from public.alexa_changes
    where household_id = v_link.household_id and undone_at is null and created_at > now() - interval '24 hours'
    order by created_at desc limit 1 for update;
  if not found then return jsonb_build_object('ok', false); end if;
  for r in select value from jsonb_array_elements(v_change.rows) loop
    if coalesce((r->>'shopping')::boolean, false) then
      if coalesce((r->>'deleted')::boolean, false) then
        if not exists (select 1 from public.shopping_list_items where id = (r->>'id')::uuid)
           and exists (select 1 from public.shopping_lists where id = (r->'before'->>'shopping_list_id')::uuid and household_id = v_link.household_id) then
          insert into public.shopping_list_items select * from jsonb_populate_record(null::public.shopping_list_items, r->'before');
        end if;
      elsif coalesce((r->>'added')::boolean, false) then
        delete from public.shopping_list_items where id = (r->>'id')::uuid and household_id = v_link.household_id;
      else
        update public.shopping_list_items set quantity = (r->'before'->>'quantity')::numeric, unit = r->'before'->>'unit',
            checked = (r->'before'->>'checked')::boolean, updated_at = now()
          where id = (r->>'id')::uuid and household_id = v_link.household_id;
      end if;
    elsif coalesce((r->>'added')::boolean, false) then
      delete from public.pantry_items where id = (r->>'id')::uuid and household_id = v_link.household_id;
      -- Ein dabei neu angelegtes Nahrungsmittel verschwindet nur, wenn es nirgends sonst benutzt wird.
      v_food := (r->>'created_food')::uuid;
      if v_food is not null then
        delete from public.household_foods f where f.id = v_food and f.household_id = v_link.household_id
          and not exists (select 1 from public.pantry_items x where x.food_item_id = f.id)
          and not exists (select 1 from public.recipe_ingredients x where x.food_item_id = f.id)
          and not exists (select 1 from public.meal_plan_entries x where x.food_item_id = f.id)
          and not exists (select 1 from public.household_food_prices x where x.food_item_id = f.id);
      end if;
    elsif (r->>'deleted')::boolean then
      if not exists (select 1 from public.pantry_items where id = (r->>'id')::uuid) then
        insert into public.pantry_items select * from jsonb_populate_record(null::public.pantry_items, r->'before');
      end if;
    else
      update public.pantry_items set quantity = (r->'before'->>'quantity')::numeric, updated_at = now()
        where id = (r->>'id')::uuid and household_id = v_link.household_id;
    end if;
  end loop;
  update public.alexa_changes set undone_at = now() where id = v_change.id;
  return jsonb_build_object('ok', true, 'label', v_change.label);
end $$;

revoke all on function public.alexa_shop_items(text, text), public.alexa_shop_remove(text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.alexa_shop_items(text, text), public.alexa_shop_remove(text, text, text, uuid[]) to anon, authenticated;
