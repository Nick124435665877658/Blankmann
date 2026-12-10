-- 0.3.66 (Nick, 10.12.2026): Alexa kann etwas von der Einkaufsliste streichen („streich Milch von der Einkaufsliste“).
-- Neu: alexa_shop_items (offene Einträge der aktuellen Liste lesen) und alexa_shop_remove (Einträge abhaken).
-- Gestrichen = abgehakt (checked), nicht gelöscht: so bleibt alexa_undo unverändert – es setzt „checked“ aus „before“ zurück.
-- Gleiches Sicherheitsmodell wie bisher (verbundene Alexa-Kennung, nur eigener Haushalt). Nicht-destruktiv.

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
  for v_item in select * from public.shopping_list_items where id = any(p_ids) and household_id = v_link.household_id and not checked for update loop
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', v_item.id, 'shopping', true, 'added', false, 'deleted', false,
      'before', jsonb_build_object('quantity', v_item.quantity, 'unit', v_item.unit, 'checked', v_item.checked)));
    update public.shopping_list_items set checked = true, updated_at = now() where id = v_item.id;
  end loop;
  if jsonb_array_length(v_rows) = 0 then raise exception 'Eintrag nicht gefunden'; end if;
  insert into public.alexa_changes(household_id, link_id, label, rows)
    values (v_link.household_id, v_link.id, left(coalesce(nullif(p_label, ''), 'Von der Einkaufsliste gestrichen'), 120), v_rows);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.alexa_shop_items(text, text), public.alexa_shop_remove(text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.alexa_shop_items(text, text), public.alexa_shop_remove(text, text, text, uuid[]) to anon, authenticated;
