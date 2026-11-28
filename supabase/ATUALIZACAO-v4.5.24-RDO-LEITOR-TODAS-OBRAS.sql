-- =============================================================================
-- CliqueObras v4.5.24 - RDO: Leitor enxerga todas as obras
-- -----------------------------------------------------------------------------
-- Antes: Proprietario e Administrador ja viam os RDOs de todas as obras ('*').
-- O Leitor (role 'viewer') so via as obras marcadas uma a uma em
-- permissions.rdo_projects, entao obra nova nunca aparecia para ele.
--
-- Agora: o Leitor tambem ve TODAS as obras no RDO, inclusive as criadas depois.
-- Somente LEITURA: as regras de gravacao (can_access_rdo_project,
-- can_edit_record, rdo_is_attachment_editable) NAO mudam. Editor e Apontador
-- continuam limitados a lista de obras marcadas.
--
-- Idempotente: pode ser executado mais de uma vez.
-- =============================================================================

begin;

-- 1) Leitura de obra no RDO (nova). Owner/admin/viewer: todas. Demais: lista.
create or replace function clique_obras_private.can_view_rdo_project(target_org uuid, target_project text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select (select auth.uid()) is not null
    and coalesce(length(trim(target_project)),0) > 0
    and exists (
      select 1
      from public.organization_members member
      where member.organization_id=target_org
        and member.user_id=(select auth.uid())
        and (
          member.role in ('owner','admin','viewer')
          or exists (
            select 1
            from jsonb_array_elements(
              case
                when jsonb_typeof(member.permissions->'rdo_projects')='array'
                  then member.permissions->'rdo_projects'
                else '[]'::jsonb
              end
            ) assigned
            where assigned->>'id'=target_project
          )
        )
    );
$function$;

revoke all on function clique_obras_private.can_view_rdo_project(uuid,text) from public;
grant execute on function clique_obras_private.can_view_rdo_project(uuid,text) to authenticated;

-- 2) Grants usados pela policy de SELECT de app_records: 'p' = '*' tambem
--    para o Leitor. O restante da funcao e identico a versao 4.2.20.
create or replace function clique_obras_private.access_grants_v4220()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when (select auth.uid()) is null then null
    else coalesce((
      select jsonb_object_agg(
               m.organization_id::text,
               jsonb_build_object(
                 -- stores visiveis; '*' quando owner/admin
                 'v', case when m.role in ('owner','admin') then '["*"]'::jsonb
                           else coalesce((
                             select jsonb_agg(s)
                               from jsonb_array_elements_text(
                                      case when jsonb_typeof(m.permissions->'view') = 'array'
                                           then m.permissions->'view' else '[]'::jsonb end) s
                              where s <> '*'), '[]'::jsonb)
                      end,
                 -- obras liberadas no RDO; '*' quando owner/admin/viewer (v4.5.24)
                 'p', case when m.role in ('owner','admin','viewer') then '["*"]'::jsonb
                           else coalesce((
                             select jsonb_agg(a->>'id')
                               from jsonb_array_elements(
                                      case when jsonb_typeof(m.permissions->'rdo_projects') = 'array'
                                           then m.permissions->'rdo_projects' else '[]'::jsonb end) a
                              where a->>'id' is not null and a->>'id' <> '*'), '[]'::jsonb)
                      end
               ))
        from public.organization_members m
       where m.user_id = (select auth.uid())
    ), '{}'::jsonb)
  end;
$function$;

-- 3) Funcao auxiliar de leitura de registro: mesma regra.
create or replace function clique_obras_private.can_view_record(target_org uuid, target_store text, target_data jsonb)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select clique_obras_private.can_view_store(target_org,target_store)
    and (
      target_store <> 'rdos'
      or clique_obras_private.can_view_rdo_project(target_org,target_data->>'projectId')
    );
$function$;

-- 4) Fotos/anexos do RDO: leitura pela nova regra (gravacao inalterada).
drop policy if exists cliqueobras_rdo_attachments_select on public.rdo_attachments;
create policy cliqueobras_rdo_attachments_select
on public.rdo_attachments for select to authenticated
using (
  clique_obras_private.can_view_store(organization_id,'rdos')
  and clique_obras_private.can_view_rdo_project(organization_id,project_id)
);

drop policy if exists "cliqueobras_rdo_files_select" on storage.objects;
create policy "cliqueobras_rdo_files_select"
on storage.objects for select to authenticated
using (
  bucket_id='rdo-evidencias'
  and clique_obras_private.can_view_store(
    clique_obras_private.safe_uuid((storage.foldername(name))[1]),
    'rdos'
  )
  and clique_obras_private.can_view_rdo_project(
    clique_obras_private.safe_uuid((storage.foldername(name))[1]),
    (storage.foldername(name))[2]
  )
);

commit;

-- Conferencia (opcional): deve listar can_view_rdo_project nas duas policies.
-- select tablename, policyname, qual from pg_policies
--  where policyname in ('cliqueobras_rdo_attachments_select','cliqueobras_rdo_files_select');
