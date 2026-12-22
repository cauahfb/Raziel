-- Impede que contas de jogador leiam ações de talentos não adquiridos e os Ápices ocultos.
-- Administradores continuam lendo tudo pelas políticas "Admins ...". Nenhum dado é alterado.
begin;

create or replace function public.can_read_talent_activity(p_talent_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.talents t
    join public.talent_progress tp on tp.talent_id = t.id
    where t.id = p_talent_id
      and tp.points > 0
      and (coalesce(t.is_supreme, false) = false or public.is_supreme_talent_unlocked(t.id))
  );
$function$;

revoke all on function public.can_read_talent_activity(uuid) from public, anon;
grant execute on function public.can_read_talent_activity(uuid) to authenticated;

alter policy "Authenticated users can read enabled talent activities"
  on public.compendium_talent_activities
  using (is_enabled = true and public.can_read_talent_activity(talent_id));

-- Os jogadores leem os Ápices pela view talent_tree_apices_safe_v2, que já mascara os ocultos.
drop policy "Authenticated can read tree apices" on public.talent_tree_apices;

commit;

-- Para desfazer:
-- alter policy "Authenticated users can read enabled talent activities" on public.compendium_talent_activities using (is_enabled = true);
-- create policy "Authenticated can read tree apices" on public.talent_tree_apices for select to authenticated using (true);
