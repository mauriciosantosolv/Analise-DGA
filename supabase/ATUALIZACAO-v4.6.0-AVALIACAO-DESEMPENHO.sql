-- =============================================================================
-- CliqueObras v4.6.0 - Avaliação de desempenho (líder + autoavaliação 360º)
-- -----------------------------------------------------------------------------
-- O que este script FAZ:
--   - cria 6 tabelas NOVAS (review_*), com RLS ligada;
--   - cria funções NOVAS (clique_obras_review_* e clique_obras_self_review_*);
--   - toda gravação passa pelas funções, que conferem permissão, equipe,
--     status e respostas. Nenhum usuário grava direto nas tabelas.
--
-- O que este script NÃO faz:
--   - não altera nenhuma tabela, coluna, policy, trigger ou função existente;
--   - não muda perfis, permissões (organization_members) nem o RDO;
--   - não lê nem grava fora das tabelas review_* (só LÊ app_records 'crew'
--     para conferir o colaborador e pegar nome/função/matrícula).
--
-- O módulo começa DESLIGADO em cada empresa (review_settings.enabled=false).
-- Link de autoavaliação: o banco guarda só o hash SHA-256 do código; o link
-- é de uso único (linha travada + chave única por colaborador e ciclo).
--
-- Idempotente: pode ser executado mais de uma vez.
-- Para desfazer: ver o bloco "DESFAZER" no fim do arquivo.
-- =============================================================================

begin;

-- 1. Funções auxiliares puras ------------------------------------------------

create or replace function clique_obras_private.review_cycle_of_v460(target_date date)
returns text
language sql
immutable
set search_path to ''
as $$
  select to_char(target_date,'YYYY')||'-'||case when extract(month from target_date)<=6 then '1' else '2' end;
$$;

create or replace function clique_obras_private.review_criteria_valid_v460(criteria jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select jsonb_typeof(criteria)='array'
    and jsonb_array_length(criteria) between 1 and 40
    and not exists (
      select 1 from jsonb_array_elements(criteria) c
      where jsonb_typeof(c)<>'object'
        or coalesce(c->>'id','') !~ '^[A-Za-z0-9_-]{1,40}$'
        or length(trim(coalesce(c->>'title','')))=0
        or length(coalesce(c->>'title',''))>160
        or coalesce(c->>'group','') not in ('comportamental','operacional')
        or length(coalesce(c->>'description',''))>1200
        or length(coalesce(c->>'selfDescription',''))>1200
    )
    and (select count(distinct c->>'id') from jsonb_array_elements(criteria) c)=jsonb_array_length(criteria);
$$;

-- respostas: {"<id do critério>": 0..4}; 0 = Não se aplica
create or replace function clique_obras_private.review_answers_valid_v460(criteria jsonb, answers jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select jsonb_typeof(answers)='object'
    and not exists (
      select 1 from jsonb_each(answers) a
      where jsonb_typeof(a.value)<>'number'
        or a.value::text not in ('0','1','2','3','4')
        or not exists (select 1 from jsonb_array_elements(criteria) c where c->>'id'=a.key)
    );
$$;

-- nota = média dos itens respondidos de 1 a 4 (Não se aplica fica fora)
create or replace function clique_obras_private.review_scores_v460(criteria jsonb, answers jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  with items as (
    select c->>'group' as grp,
      case when jsonb_typeof(answers->(c->>'id'))='number' then (answers->>(c->>'id'))::numeric end as v
    from jsonb_array_elements(coalesce(criteria,'[]'::jsonb)) c
  )
  select jsonb_build_object(
    'score',round(avg(v) filter (where v between 1 and 4),2),
    'behavioral',round(avg(v) filter (where v between 1 and 4 and grp='comportamental'),2),
    'operational',round(avg(v) filter (where v between 1 and 4 and grp='operacional'),2),
    'answered',count(v),
    'total',count(*)
  ) from items;
$$;

create or replace function clique_obras_private.review_default_criteria_v460()
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select $json$[
  {"id":"c01","group":"comportamental","title":"Qualidade do trabalho",
   "description":"Executa as atividades com precisão e qualidade. Entrega serviços com bom acabamento. Mantém o local de trabalho limpo e organizado. Demonstra atenção aos detalhes na execução. Evita retrabalho por erros de execução.",
   "selfDescription":"Executo as atividades com precisão e qualidade, com bom acabamento, atenção aos detalhes e sem retrabalho."},
  {"id":"c02","group":"comportamental","title":"Pontualidade",
   "description":"Cumpre os horários de entrada e saída. Chega no horário definido para embarque no transporte. Demonstra compromisso com os horários estabelecidos.",
   "selfDescription":"Cumpro os horários de entrada, saída e embarque no transporte."},
  {"id":"c03","group":"comportamental","title":"Responsabilidade",
   "description":"Demonstra comprometimento com o trabalho. Cuida das ferramentas e equipamentos. Evita desperdício de materiais. Assume responsabilidade pelos próprios erros.",
   "selfDescription":"Sou comprometido, cuido das ferramentas e equipamentos, evito desperdício e assumo meus erros."},
  {"id":"c04","group":"comportamental","title":"Segurança no trabalho",
   "description":"Utiliza corretamente os EPIs. Segue normas de segurança (NRs). Não realiza atividades inseguras. Zela pela segurança própria e da equipe.",
   "selfDescription":"Uso corretamente os EPIs, sigo as NRs, não faço atividades inseguras e zelo pela minha segurança e da equipe."},
  {"id":"c05","group":"comportamental","title":"Relacionamento interpessoal e trabalho em equipe",
   "description":"Trata colegas, superiores e terceiros com respeito. Mantém boa convivência no ambiente de trabalho. Evita conflitos e discussões. Aceita orientações e comunica-se de forma clara e respeitosa.",
   "selfDescription":"Trato todos com respeito, evito conflitos, aceito orientações e me comunico de forma clara."},
  {"id":"c06","group":"comportamental","title":"Proatividade",
   "description":"Toma iniciativa nas atividades. Não espera ordens para agir quando necessário. Sugere melhorias para o trabalho. Demonstra interesse em aprender.",
   "selfDescription":"Tomo iniciativa, não espero ordens quando é preciso agir, sugiro melhorias e busco aprender."},
  {"id":"c07","group":"operacional","title":"Canteiro de obras",
   "description":"Mantém os materiais à disposição da equipe. As ferramentas manuais e elétricas limpas e prontas para uso.",
   "selfDescription":"Mantenho os materiais à disposição da equipe e as ferramentas limpas e prontas para uso."},
  {"id":"c08","group":"operacional","title":"Infraestrutura",
   "description":"Auxilia o eletricista na montagem de calhas elétricas e eletrodutos.",
   "selfDescription":"Auxilio o eletricista na montagem de calhas elétricas e eletrodutos."},
  {"id":"c09","group":"operacional","title":"Instalações",
   "description":"Auxilia o eletricista na instalação e substituição de componentes elétricos.",
   "selfDescription":"Auxilio o eletricista na instalação e substituição de componentes elétricos."},
  {"id":"c10","group":"operacional","title":"Organização e limpeza",
   "description":"Mantém a frente de serviço organizada e limpa durante e ao final do expediente.",
   "selfDescription":"Mantenho a frente de serviço organizada e limpa durante e ao final do expediente."}
  ]$json$::jsonb;
$$;

-- 2. Tabelas novas -------------------------------------------------------------

create table if not exists public.review_settings(
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  enabled boolean not null default false,
  leaders_enabled boolean not null default false,
  self_review_enabled boolean not null default false,
  link_days integer not null default 7 check (link_days between 1 and 60),
  leader_weight integer not null default 70 check (leader_weight between 0 and 100),
  framing_source text not null default 'leader' check (framing_source in ('leader','360')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.review_forms(
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  roles text[] not null default '{}',
  criteria jsonb not null check (clique_obras_private.review_criteria_valid_v460(criteria)),
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists review_forms_one_default
  on public.review_forms(organization_id) where is_default and active;

create table if not exists public.review_reviewers(
  organization_id uuid not null,
  user_id uuid not null,
  crew_ids text[] not null default '{}',
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (organization_id,user_id),
  foreign key (organization_id,user_id)
    references public.organization_members(organization_id,user_id) on delete cascade
);

create table if not exists public.review_evaluations(
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  crew_id text not null,
  crew_name text not null default '',
  crew_role text not null default '',
  crew_registration text not null default '',
  cycle text not null check (cycle ~ '^[0-9]{4}-[12]$'),
  review_date date not null,
  project_id text,
  project_label text not null default '',
  form_id uuid,
  form_name text not null default '',
  criteria jsonb not null,
  answers jsonb not null default '{}'::jsonb,
  score numeric(4,2),
  behavioral_score numeric(4,2),
  operational_score numeric(4,2),
  strengths text not null default '',
  improvements text not null default '',
  action_plan text not null default '',
  recommendation text not null default '',
  feedback_date date,
  employee_acknowledged boolean not null default false,
  employee_comment text not null default '',
  status text not null default 'draft' check (status in ('draft','submitted','validated','returned')),
  return_reason text not null default '',
  evaluator_id uuid,
  evaluator_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by uuid,
  unique (organization_id,crew_id,cycle)
);
create index if not exists review_evaluations_org_cycle on public.review_evaluations(organization_id,cycle);

create table if not exists public.review_self_links(
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  crew_id text not null,
  crew_name text not null default '',
  cycle text not null check (cycle ~ '^[0-9]{4}-[12]$'),
  form_id uuid,
  criteria jsonb not null,
  token_hash bytea not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid
);
create index if not exists review_self_links_crew on public.review_self_links(organization_id,crew_id,cycle);

create table if not exists public.review_self_answers(
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  link_id uuid not null unique references public.review_self_links(id) on delete cascade,
  crew_id text not null,
  crew_name text not null default '',
  cycle text not null,
  criteria jsonb not null,
  answers jsonb not null,
  score numeric(4,2),
  behavioral_score numeric(4,2),
  operational_score numeric(4,2),
  strengths text not null default '',
  improvements text not null default '',
  support_needed text not null default '',
  submitted_at timestamptz not null default now(),
  unique (organization_id,crew_id,cycle)
);

-- 3. Quem vê o quê ---------------------------------------------------------------

-- equipe do avaliador (null = não é avaliador ativo ou o módulo/acesso está desligado)
create or replace function clique_obras_private.review_leader_crew_v460(target_org uuid)
returns text[]
language sql
stable
security definer
set search_path to ''
as $$
  select r.crew_ids
  from public.review_reviewers r
  join public.review_settings s on s.organization_id=r.organization_id
  where r.organization_id=target_org
    and r.user_id=(select auth.uid())
    and r.active and s.enabled and s.leaders_enabled;
$$;

create or replace function clique_obras_private.review_can_see_crew_v460(target_org uuid, target_crew text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select (select auth.uid()) is not null and (
    clique_obras_private.is_org_admin(target_org)
    or coalesce(target_crew = any(clique_obras_private.review_leader_crew_v460(target_org)),false)
  );
$$;

revoke all on function clique_obras_private.review_leader_crew_v460(uuid) from public, anon;
revoke all on function clique_obras_private.review_can_see_crew_v460(uuid,text) from public, anon;
grant execute on function clique_obras_private.review_leader_crew_v460(uuid) to authenticated;
grant execute on function clique_obras_private.review_can_see_crew_v460(uuid,text) to authenticated;

alter table public.review_settings enable row level security;
alter table public.review_forms enable row level security;
alter table public.review_reviewers enable row level security;
alter table public.review_evaluations enable row level security;
alter table public.review_self_links enable row level security;
alter table public.review_self_answers enable row level security;

revoke all on table public.review_settings, public.review_forms, public.review_reviewers,
  public.review_evaluations, public.review_self_links, public.review_self_answers from public, anon, authenticated;
grant select on table public.review_settings, public.review_forms, public.review_reviewers,
  public.review_evaluations, public.review_self_answers to authenticated;
-- o hash do código do link nunca sai do banco
grant select (id,organization_id,crew_id,crew_name,cycle,form_id,created_by,created_at,expires_at,used_at,revoked_at)
  on table public.review_self_links to authenticated;

drop policy if exists review_settings_select on public.review_settings;
create policy review_settings_select on public.review_settings for select to authenticated
  using (clique_obras_private.is_org_member(organization_id));

drop policy if exists review_forms_select on public.review_forms;
create policy review_forms_select on public.review_forms for select to authenticated
  using (clique_obras_private.is_org_member(organization_id));

drop policy if exists review_reviewers_select on public.review_reviewers;
create policy review_reviewers_select on public.review_reviewers for select to authenticated
  using (clique_obras_private.is_org_admin(organization_id) or user_id=(select auth.uid()));

drop policy if exists review_evaluations_select on public.review_evaluations;
create policy review_evaluations_select on public.review_evaluations for select to authenticated
  using (
    clique_obras_private.review_can_see_crew_v460(organization_id,crew_id)
    or (evaluator_id=(select auth.uid()) and clique_obras_private.review_leader_crew_v460(organization_id) is not null)
  );

drop policy if exists review_self_links_select on public.review_self_links;
create policy review_self_links_select on public.review_self_links for select to authenticated
  using (clique_obras_private.review_can_see_crew_v460(organization_id,crew_id));

drop policy if exists review_self_answers_select on public.review_self_answers;
create policy review_self_answers_select on public.review_self_answers for select to authenticated
  using (clique_obras_private.review_can_see_crew_v460(organization_id,crew_id));

-- 4. Funções do sistema (usuário logado) ----------------------------------------

create or replace function clique_obras_private.review_form_for_role_v460(target_org uuid, target_role text)
returns public.review_forms
language sql
stable
security definer
set search_path to ''
as $$
  select f.* from public.review_forms f
  where f.organization_id=target_org and f.active
    and (f.is_default or exists (
      select 1 from unnest(f.roles) r where lower(trim(r))=lower(trim(coalesce(target_role,'')))
    ))
  order by case when f.is_default then 1 else 0 end, f.created_at
  limit 1;
$$;
revoke all on function clique_obras_private.review_form_for_role_v460(uuid,text) from public, anon, authenticated;

create or replace function public.clique_obras_review_context(target_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  admin_user boolean;
  cfg public.review_settings;
  team text[];
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_member(target_organization_id) then
    raise exception 'Acesso negado à organização.';
  end if;
  admin_user:=clique_obras_private.is_org_admin(target_organization_id);
  if admin_user then
    insert into public.review_settings(organization_id) values (target_organization_id)
      on conflict (organization_id) do nothing;
    if not exists (select 1 from public.review_forms f where f.organization_id=target_organization_id) then
      insert into public.review_forms(organization_id,name,roles,criteria,is_default)
      values (target_organization_id,'Avaliação individual · Rev. 00','{}',
        clique_obras_private.review_default_criteria_v460(),true);
    end if;
  end if;
  select * into cfg from public.review_settings s where s.organization_id=target_organization_id;
  team:=clique_obras_private.review_leader_crew_v460(target_organization_id);
  return jsonb_build_object(
    'installed',true,
    'version','4.6.0',
    'isAdmin',admin_user,
    'isReviewer',team is not null,
    'settings',coalesce(to_jsonb(cfg)-'organization_id',jsonb_build_object(
      'enabled',false,'leaders_enabled',false,'self_review_enabled',false,
      'link_days',7,'leader_weight',70,'framing_source','leader')),
    'team',case when team is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.record_id,'name',coalesce(r.data->>'name',''),
        'registration',coalesce(r.data->>'registration',''),
        'internalRole',coalesce(r.data->>'internalRole',''),
        'active',coalesce(r.data->'active','true'::jsonb),
        'inactiveSince',coalesce(r.data->>'inactiveSince','')
      ) order by r.data->>'name')
      from public.app_records r
      where r.organization_id=target_organization_id and r.store='crew'
        and r.record_id=any(team) and coalesce(r.data->>'recordType','')<>'role'
    ),'[]'::jsonb) end,
    'forms',coalesce((
      select jsonb_agg(to_jsonb(f)-'organization_id' order by f.is_default desc,f.name)
      from public.review_forms f
      where f.organization_id=target_organization_id and f.active
    ),'[]'::jsonb)
  );
end;
$$;

create or replace function public.clique_obras_review_save_settings(target_organization_id uuid, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  saved public.review_settings;
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_admin(target_organization_id) then
    raise exception 'Somente proprietário ou administrador pode alterar a avaliação de desempenho.';
  end if;
  if jsonb_typeof(payload)<>'object' then raise exception 'Configuração inválida.'; end if;
  insert into public.review_settings(organization_id) values (target_organization_id)
    on conflict (organization_id) do nothing;
  update public.review_settings s set
    enabled=coalesce((payload->>'enabled')::boolean,s.enabled),
    leaders_enabled=coalesce((payload->>'leaders_enabled')::boolean,s.leaders_enabled),
    self_review_enabled=coalesce((payload->>'self_review_enabled')::boolean,s.self_review_enabled),
    link_days=coalesce(least(60,greatest(1,(payload->>'link_days')::integer)),s.link_days),
    leader_weight=coalesce(least(100,greatest(0,(payload->>'leader_weight')::integer)),s.leader_weight),
    framing_source=case when payload->>'framing_source' in ('leader','360') then payload->>'framing_source' else s.framing_source end,
    updated_at=now(),
    updated_by=(select auth.uid())
  where s.organization_id=target_organization_id
  returning * into saved;
  return to_jsonb(saved)-'organization_id';
end;
$$;

create or replace function public.clique_obras_review_save_form(target_organization_id uuid, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  saved public.review_forms;
  form_id uuid:=nullif(payload->>'id','')::uuid;
  role_list text[];
  make_default boolean:=coalesce((payload->>'is_default')::boolean,false);
  keep_active boolean:=coalesce((payload->>'active')::boolean,true);
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_admin(target_organization_id) then
    raise exception 'Somente proprietário ou administrador pode alterar formulários.';
  end if;
  if not clique_obras_private.review_criteria_valid_v460(payload->'criteria') then
    raise exception 'Itens do formulário inválidos: cada item precisa de título e grupo (comportamental ou operacional).';
  end if;
  select coalesce(array_agg(distinct left(trim(r),80)) filter (where length(trim(r))>0),'{}')
    into role_list
  from jsonb_array_elements_text(case when jsonb_typeof(payload->'roles')='array' then payload->'roles' else '[]'::jsonb end) r;
  if form_id is not null then
    select * into saved from public.review_forms f
      where f.id=form_id and f.organization_id=target_organization_id for update;
    if not found then raise exception 'Formulário não encontrado.'; end if;
    if saved.is_default and not keep_active then
      raise exception 'O formulário padrão não pode ser desativado. Torne outro formulário padrão antes.';
    end if;
  end if;
  if make_default and keep_active then
    update public.review_forms f set is_default=false, updated_at=now()
      where f.organization_id=target_organization_id and f.is_default and f.id is distinct from form_id;
  end if;
  if form_id is null then
    insert into public.review_forms(organization_id,name,roles,criteria,is_default,active)
    values (target_organization_id,left(trim(coalesce(payload->>'name','')),120),role_list,payload->'criteria',
      make_default or not exists (select 1 from public.review_forms f where f.organization_id=target_organization_id and f.is_default and f.active),
      true)
    returning * into saved;
  else
    update public.review_forms f set
      name=left(trim(coalesce(payload->>'name',f.name)),120),
      roles=role_list,
      criteria=payload->'criteria',
      is_default=f.is_default or make_default,
      active=keep_active,
      updated_at=now()
    where f.id=form_id
    returning * into saved;
  end if;
  return to_jsonb(saved)-'organization_id';
end;
$$;

create or replace function public.clique_obras_review_save_reviewer(
  target_organization_id uuid, target_user_id uuid, target_crew_ids text[], target_active boolean)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  saved public.review_reviewers;
  valid_ids text[];
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_admin(target_organization_id) then
    raise exception 'Somente proprietário ou administrador pode definir avaliadores.';
  end if;
  if not exists (select 1 from public.organization_members m
      where m.organization_id=target_organization_id and m.user_id=target_user_id) then
    raise exception 'Usuário não pertence a esta organização.';
  end if;
  select coalesce(array_agg(r.record_id order by r.record_id),'{}') into valid_ids
  from public.app_records r
  where r.organization_id=target_organization_id and r.store='crew'
    and coalesce(r.data->>'recordType','')<>'role'
    and r.record_id=any(coalesce(target_crew_ids,'{}'));
  insert into public.review_reviewers(organization_id,user_id,crew_ids,active,updated_at,updated_by)
  values (target_organization_id,target_user_id,valid_ids,coalesce(target_active,true),now(),(select auth.uid()))
  on conflict (organization_id,user_id) do update set
    crew_ids=excluded.crew_ids, active=excluded.active, updated_at=now(), updated_by=excluded.updated_by
  returning * into saved;
  return to_jsonb(saved)-'organization_id';
end;
$$;

create or replace function public.clique_obras_review_save(target_organization_id uuid, payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  me uuid:=(select auth.uid());
  admin_user boolean;
  team text[];
  target_crew text:=coalesce(payload->>'crewId','');
  crew_data jsonb;
  current_row public.review_evaluations;
  saved public.review_evaluations;
  chosen public.review_forms;
  crit jsonb;
  ans jsonb:=coalesce(payload->'answers','{}'::jsonb);
  scores jsonb;
  review_day date;
  review_cycle text;
  do_submit boolean:=coalesce((payload->>'submit')::boolean,false);
  me_name text;
  row_id uuid:=nullif(payload->>'id','')::uuid;
begin
  if me is null or not clique_obras_private.is_org_member(target_organization_id) then
    raise exception 'Acesso negado à organização.';
  end if;
  admin_user:=clique_obras_private.is_org_admin(target_organization_id);
  team:=clique_obras_private.review_leader_crew_v460(target_organization_id);
  if not admin_user and team is null then
    raise exception 'Seu usuário não está habilitado como avaliador.';
  end if;
  if not admin_user and not (target_crew=any(team)) then
    raise exception 'Este colaborador não faz parte da sua equipe de avaliação.';
  end if;
  select r.data into crew_data from public.app_records r
  where r.organization_id=target_organization_id and r.store='crew' and r.record_id=target_crew
    and coalesce(r.data->>'recordType','')<>'role';
  if crew_data is null then raise exception 'Colaborador não encontrado.'; end if;

  review_day:=coalesce(nullif(payload->>'reviewDate','')::date,(now() at time zone 'America/Sao_Paulo')::date);
  if review_day>(now() at time zone 'America/Sao_Paulo')::date+1 then
    raise exception 'A data da avaliação não pode ser futura.';
  end if;
  review_cycle:=clique_obras_private.review_cycle_of_v460(review_day);

  if row_id is not null then
    select * into current_row from public.review_evaluations e
      where e.id=row_id and e.organization_id=target_organization_id for update;
    if not found then raise exception 'Avaliação não encontrada.'; end if;
    if current_row.status not in ('draft','returned') then
      raise exception 'Avaliação enviada ou validada não pode ser alterada.';
    end if;
    if not admin_user and current_row.evaluator_id is distinct from me then
      raise exception 'Somente quem criou a avaliação pode alterá-la.';
    end if;
    if current_row.crew_id<>target_crew then
      raise exception 'Não é possível trocar o colaborador de uma avaliação.';
    end if;
    crit:=current_row.criteria;
  else
    if nullif(payload->>'formId','') is not null then
      select * into chosen from public.review_forms f
        where f.id=(payload->>'formId')::uuid and f.organization_id=target_organization_id and f.active;
    end if;
    if chosen.id is null then
      chosen:=clique_obras_private.review_form_for_role_v460(target_organization_id,crew_data->>'internalRole');
    end if;
    if chosen.id is null then raise exception 'Nenhum formulário de avaliação ativo.'; end if;
    crit:=chosen.criteria;
  end if;

  if exists (select 1 from public.review_evaluations e
      where e.organization_id=target_organization_id and e.crew_id=target_crew
        and e.cycle=review_cycle and e.id is distinct from row_id) then
    raise exception 'Já existe avaliação de % neste ciclo (%).',coalesce(crew_data->>'name','este colaborador'),review_cycle;
  end if;
  if not clique_obras_private.review_answers_valid_v460(crit,ans) then
    raise exception 'Respostas inválidas.';
  end if;
  if do_submit then
    if (select count(*) from jsonb_object_keys(ans))<>jsonb_array_length(crit) then
      raise exception 'Responda todos os itens antes de enviar (use "Não se aplica" quando for o caso).';
    end if;
    if length(trim(coalesce(payload->>'strengths','')))=0 or length(trim(coalesce(payload->>'improvements','')))=0 then
      raise exception 'Preencha pontos fortes e pontos a desenvolver antes de enviar.';
    end if;
  end if;
  scores:=clique_obras_private.review_scores_v460(crit,ans);
  select coalesce(nullif(trim(p.full_name),''),p.email,'') into me_name from public.profiles p where p.id=me;

  if row_id is null then
    insert into public.review_evaluations(
      organization_id,crew_id,crew_name,crew_role,crew_registration,cycle,review_date,
      project_id,project_label,form_id,form_name,criteria,answers,score,behavioral_score,operational_score,
      strengths,improvements,action_plan,recommendation,feedback_date,employee_acknowledged,employee_comment,
      status,evaluator_id,evaluator_name,submitted_at)
    values (
      target_organization_id,target_crew,left(coalesce(crew_data->>'name',''),180),
      left(coalesce(crew_data->>'internalRole',''),120),left(coalesce(crew_data->>'registration',''),60),
      review_cycle,review_day,
      nullif(left(coalesce(payload->>'projectId',''),120),''),left(coalesce(payload->>'projectLabel',''),180),
      chosen.id,chosen.name,crit,ans,
      (scores->>'score')::numeric,(scores->>'behavioral')::numeric,(scores->>'operational')::numeric,
      left(coalesce(payload->>'strengths',''),4000),left(coalesce(payload->>'improvements',''),4000),
      left(coalesce(payload->>'actionPlan',''),4000),left(coalesce(payload->>'recommendation',''),120),
      nullif(payload->>'feedbackDate','')::date,coalesce((payload->>'acknowledged')::boolean,false),
      left(coalesce(payload->>'employeeComment',''),4000),
      case when do_submit then 'submitted' else 'draft' end,me,coalesce(me_name,''),
      case when do_submit then now() end)
    returning * into saved;
  else
    update public.review_evaluations e set
      cycle=review_cycle, review_date=review_day,
      project_id=nullif(left(coalesce(payload->>'projectId',''),120),''),
      project_label=left(coalesce(payload->>'projectLabel',''),180),
      answers=ans,
      score=(scores->>'score')::numeric, behavioral_score=(scores->>'behavioral')::numeric,
      operational_score=(scores->>'operational')::numeric,
      strengths=left(coalesce(payload->>'strengths',''),4000),
      improvements=left(coalesce(payload->>'improvements',''),4000),
      action_plan=left(coalesce(payload->>'actionPlan',''),4000),
      recommendation=left(coalesce(payload->>'recommendation',''),120),
      feedback_date=nullif(payload->>'feedbackDate','')::date,
      employee_acknowledged=coalesce((payload->>'acknowledged')::boolean,false),
      employee_comment=left(coalesce(payload->>'employeeComment',''),4000),
      status=case when do_submit then 'submitted' else e.status end,
      submitted_at=case when do_submit then now() else e.submitted_at end,
      updated_at=now()
    where e.id=row_id
    returning * into saved;
  end if;
  return to_jsonb(saved);
end;
$$;

create or replace function public.clique_obras_review_decide(
  target_organization_id uuid, target_id uuid, decision text, reason text default '')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  current_row public.review_evaluations;
  saved public.review_evaluations;
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_admin(target_organization_id) then
    raise exception 'Somente proprietário ou administrador pode validar avaliações.';
  end if;
  select * into current_row from public.review_evaluations e
    where e.id=target_id and e.organization_id=target_organization_id for update;
  if not found then raise exception 'Avaliação não encontrada.'; end if;
  if decision='validate' and current_row.status<>'submitted' then
    raise exception 'Só é possível validar uma avaliação enviada.';
  elsif decision='return' and current_row.status<>'submitted' then
    raise exception 'Só é possível devolver uma avaliação enviada.';
  elsif decision='reopen' and current_row.status<>'validated' then
    raise exception 'Só é possível reabrir uma avaliação validada.';
  elsif decision not in ('validate','return','reopen') then
    raise exception 'Decisão inválida.';
  end if;
  if decision in ('return','reopen') and length(trim(coalesce(reason,'')))=0 then
    raise exception 'Informe o motivo.';
  end if;
  update public.review_evaluations e set
    status=case when decision='validate' then 'validated' else 'returned' end,
    return_reason=case when decision='validate' then '' else left(trim(reason),1000) end,
    decided_at=now(), decided_by=(select auth.uid()), updated_at=now()
  where e.id=target_id
  returning * into saved;
  return to_jsonb(saved);
end;
$$;

create or replace function public.clique_obras_review_delete(target_organization_id uuid, target_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  current_row public.review_evaluations;
  admin_user boolean;
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_member(target_organization_id) then
    raise exception 'Acesso negado à organização.';
  end if;
  admin_user:=clique_obras_private.is_org_admin(target_organization_id);
  select * into current_row from public.review_evaluations e
    where e.id=target_id and e.organization_id=target_organization_id for update;
  if not found then return false; end if;
  if current_row.status='validated' then
    raise exception 'Avaliação validada não pode ser excluída. Reabra antes, se precisar.';
  end if;
  if not admin_user and (
      current_row.evaluator_id is distinct from (select auth.uid())
      or current_row.status not in ('draft','returned')
      or clique_obras_private.review_leader_crew_v460(target_organization_id) is null) then
    raise exception 'Você só pode excluir rascunhos criados por você.';
  end if;
  delete from public.review_evaluations e where e.id=target_id;
  return true;
end;
$$;

create or replace function public.clique_obras_review_create_link(target_organization_id uuid, target_crew_id text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  me uuid:=(select auth.uid());
  cfg public.review_settings;
  crew_data jsonb;
  chosen public.review_forms;
  cycle_now text:=clique_obras_private.review_cycle_of_v460((now() at time zone 'America/Sao_Paulo')::date);
  raw_token text;
  saved public.review_self_links;
begin
  if me is null or not clique_obras_private.is_org_member(target_organization_id) then
    raise exception 'Acesso negado à organização.';
  end if;
  select * into cfg from public.review_settings s where s.organization_id=target_organization_id;
  if cfg.organization_id is null or not cfg.enabled or not cfg.self_review_enabled then
    raise exception 'A autoavaliação por link está desligada. Peça ao administrador para habilitar.';
  end if;
  if not clique_obras_private.review_can_see_crew_v460(target_organization_id,target_crew_id) then
    raise exception 'Este colaborador não faz parte da sua equipe de avaliação.';
  end if;
  select r.data into crew_data from public.app_records r
  where r.organization_id=target_organization_id and r.store='crew' and r.record_id=target_crew_id
    and coalesce(r.data->>'recordType','')<>'role';
  if crew_data is null then raise exception 'Colaborador não encontrado.'; end if;
  if exists (select 1 from public.review_self_answers a
      where a.organization_id=target_organization_id and a.crew_id=target_crew_id and a.cycle=cycle_now) then
    raise exception 'A autoavaliação deste colaborador neste ciclo já foi respondida.';
  end if;
  chosen:=clique_obras_private.review_form_for_role_v460(target_organization_id,crew_data->>'internalRole');
  if chosen.id is null then raise exception 'Nenhum formulário de avaliação ativo.'; end if;
  -- um link aberto por colaborador e ciclo: o anterior é cancelado
  update public.review_self_links l set revoked_at=now(), revoked_by=me
  where l.organization_id=target_organization_id and l.crew_id=target_crew_id and l.cycle=cycle_now
    and l.used_at is null and l.revoked_at is null;
  raw_token:=translate(encode(extensions.gen_random_bytes(24),'base64'),'+/','-_');
  insert into public.review_self_links(organization_id,crew_id,crew_name,cycle,form_id,criteria,token_hash,created_by,expires_at)
  values (target_organization_id,target_crew_id,left(coalesce(crew_data->>'name',''),180),cycle_now,chosen.id,chosen.criteria,
    extensions.digest(convert_to(raw_token,'UTF8'),'sha256'),me,now()+make_interval(days=>cfg.link_days))
  returning * into saved;
  return jsonb_build_object('id',saved.id,'token',raw_token,'expiresAt',saved.expires_at,'cycle',saved.cycle,
    'crewId',saved.crew_id,'crewName',saved.crew_name);
end;
$$;

create or replace function public.clique_obras_review_revoke_link(target_organization_id uuid, target_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  link_row public.review_self_links;
begin
  if (select auth.uid()) is null or not clique_obras_private.is_org_member(target_organization_id) then
    raise exception 'Acesso negado à organização.';
  end if;
  select * into link_row from public.review_self_links l
    where l.id=target_link_id and l.organization_id=target_organization_id for update;
  if not found then return false; end if;
  if not clique_obras_private.review_can_see_crew_v460(target_organization_id,link_row.crew_id) then
    raise exception 'Este colaborador não faz parte da sua equipe de avaliação.';
  end if;
  if link_row.used_at is not null then raise exception 'Este link já foi respondido.'; end if;
  update public.review_self_links l set revoked_at=coalesce(l.revoked_at,now()), revoked_by=coalesce(l.revoked_by,(select auth.uid()))
    where l.id=target_link_id;
  return true;
end;
$$;

-- 5. Funções públicas do link (colaborador, sem login) ---------------------------

create or replace function public.clique_obras_self_review_open(link_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  link_row public.review_self_links;
  cfg public.review_settings;
  org_name text;
begin
  if link_token is null or link_token !~ '^[A-Za-z0-9_-]{20,80}$' then
    return jsonb_build_object('status','invalid');
  end if;
  select * into link_row from public.review_self_links l
    where l.token_hash=extensions.digest(convert_to(link_token,'UTF8'),'sha256');
  if not found then return jsonb_build_object('status','invalid'); end if;
  if link_row.used_at is not null then
    return jsonb_build_object('status','used','usedAt',link_row.used_at);
  end if;
  if exists (select 1 from public.review_self_answers a
      where a.organization_id=link_row.organization_id and a.crew_id=link_row.crew_id and a.cycle=link_row.cycle) then
    return jsonb_build_object('status','used');
  end if;
  if link_row.revoked_at is not null then return jsonb_build_object('status','revoked'); end if;
  if link_row.expires_at<now() then return jsonb_build_object('status','expired'); end if;
  select * into cfg from public.review_settings s where s.organization_id=link_row.organization_id;
  if cfg.organization_id is null or not cfg.enabled or not cfg.self_review_enabled then
    return jsonb_build_object('status','disabled');
  end if;
  select o.name into org_name from public.organizations o where o.id=link_row.organization_id;
  return jsonb_build_object(
    'status','ok',
    'firstName',split_part(trim(link_row.crew_name),' ',1),
    'organization',coalesce(org_name,''),
    'cycle',link_row.cycle,
    'expiresAt',link_row.expires_at,
    'criteria',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',c->>'id','group',c->>'group','title',c->>'title',
        'text',coalesce(nullif(c->>'selfDescription',''),c->>'description',''))),'[]'::jsonb)
      from jsonb_array_elements(link_row.criteria) c)
  );
end;
$$;

create or replace function public.clique_obras_self_review_submit(
  link_token text, answers jsonb, strengths text, improvements text, support_needed text default '')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  link_row public.review_self_links;
  cfg public.review_settings;
  scores jsonb;
  saved public.review_self_answers;
begin
  if link_token is null or link_token !~ '^[A-Za-z0-9_-]{20,80}$' then
    raise exception 'Link inválido.';
  end if;
  select * into link_row from public.review_self_links l
    where l.token_hash=extensions.digest(convert_to(link_token,'UTF8'),'sha256')
    for update;
  if not found then raise exception 'Link inválido.'; end if;
  if link_row.used_at is not null then raise exception 'Esta autoavaliação já foi enviada.'; end if;
  if link_row.revoked_at is not null then raise exception 'Este link foi cancelado.'; end if;
  if link_row.expires_at<now() then raise exception 'Este link venceu.'; end if;
  select * into cfg from public.review_settings s where s.organization_id=link_row.organization_id;
  if cfg.organization_id is null or not cfg.enabled or not cfg.self_review_enabled then
    raise exception 'A autoavaliação está desligada no momento.';
  end if;
  if not clique_obras_private.review_answers_valid_v460(link_row.criteria,answers)
     or (select count(*) from jsonb_object_keys(answers))<>jsonb_array_length(link_row.criteria) then
    raise exception 'Responda todos os itens antes de enviar.';
  end if;
  if length(trim(coalesce(strengths,'')))=0 or length(trim(coalesce(improvements,'')))=0 then
    raise exception 'Responda o que você faz de melhor e onde quer melhorar.';
  end if;
  scores:=clique_obras_private.review_scores_v460(link_row.criteria,answers);
  begin
    insert into public.review_self_answers(organization_id,link_id,crew_id,crew_name,cycle,criteria,answers,
      score,behavioral_score,operational_score,strengths,improvements,support_needed)
    values (link_row.organization_id,link_row.id,link_row.crew_id,link_row.crew_name,link_row.cycle,link_row.criteria,answers,
      (scores->>'score')::numeric,(scores->>'behavioral')::numeric,(scores->>'operational')::numeric,
      left(trim(strengths),2000),left(trim(improvements),2000),left(trim(coalesce(support_needed,'')),2000))
    returning * into saved;
  exception when unique_violation then
    raise exception 'Esta autoavaliação já foi enviada.';
  end;
  update public.review_self_links l set used_at=saved.submitted_at where l.id=link_row.id;
  return jsonb_build_object('status','ok','submittedAt',saved.submitted_at);
end;
$$;

-- 6. Quem pode chamar cada função -------------------------------------------------

revoke all on function clique_obras_private.review_cycle_of_v460(date) from public, anon;
revoke all on function clique_obras_private.review_criteria_valid_v460(jsonb) from public, anon;
revoke all on function clique_obras_private.review_answers_valid_v460(jsonb,jsonb) from public, anon;
revoke all on function clique_obras_private.review_scores_v460(jsonb,jsonb) from public, anon;
revoke all on function clique_obras_private.review_default_criteria_v460() from public, anon;
grant execute on function clique_obras_private.review_criteria_valid_v460(jsonb) to authenticated;

revoke all on function public.clique_obras_review_context(uuid) from public, anon;
revoke all on function public.clique_obras_review_save_settings(uuid,jsonb) from public, anon;
revoke all on function public.clique_obras_review_save_form(uuid,jsonb) from public, anon;
revoke all on function public.clique_obras_review_save_reviewer(uuid,uuid,text[],boolean) from public, anon;
revoke all on function public.clique_obras_review_save(uuid,jsonb) from public, anon;
revoke all on function public.clique_obras_review_decide(uuid,uuid,text,text) from public, anon;
revoke all on function public.clique_obras_review_delete(uuid,uuid) from public, anon;
revoke all on function public.clique_obras_review_create_link(uuid,text) from public, anon;
revoke all on function public.clique_obras_review_revoke_link(uuid,uuid) from public, anon;
grant execute on function public.clique_obras_review_context(uuid) to authenticated;
grant execute on function public.clique_obras_review_save_settings(uuid,jsonb) to authenticated;
grant execute on function public.clique_obras_review_save_form(uuid,jsonb) to authenticated;
grant execute on function public.clique_obras_review_save_reviewer(uuid,uuid,text[],boolean) to authenticated;
grant execute on function public.clique_obras_review_save(uuid,jsonb) to authenticated;
grant execute on function public.clique_obras_review_decide(uuid,uuid,text,text) to authenticated;
grant execute on function public.clique_obras_review_delete(uuid,uuid) to authenticated;
grant execute on function public.clique_obras_review_create_link(uuid,text) to authenticated;
grant execute on function public.clique_obras_review_revoke_link(uuid,uuid) to authenticated;

revoke all on function public.clique_obras_self_review_open(text) from public;
revoke all on function public.clique_obras_self_review_submit(text,jsonb,text,text,text) from public;
grant execute on function public.clique_obras_self_review_open(text) to anon, authenticated;
grant execute on function public.clique_obras_self_review_submit(text,jsonb,text,text,text) to anon, authenticated;

commit;

-- Conferência (opcional):
-- select tablename, rowsecurity from pg_tables where tablename like 'review\_%';
--
-- DESFAZER (apaga SOMENTE o módulo de avaliação e os dados dele):
-- begin;
-- drop function if exists public.clique_obras_self_review_submit(text,jsonb,text,text,text);
-- drop function if exists public.clique_obras_self_review_open(text);
-- drop function if exists public.clique_obras_review_revoke_link(uuid,uuid);
-- drop function if exists public.clique_obras_review_create_link(uuid,text);
-- drop function if exists public.clique_obras_review_delete(uuid,uuid);
-- drop function if exists public.clique_obras_review_decide(uuid,uuid,text,text);
-- drop function if exists public.clique_obras_review_save(uuid,jsonb);
-- drop function if exists public.clique_obras_review_save_reviewer(uuid,uuid,text[],boolean);
-- drop function if exists public.clique_obras_review_save_form(uuid,jsonb);
-- drop function if exists public.clique_obras_review_save_settings(uuid,jsonb);
-- drop function if exists public.clique_obras_review_context(uuid);
-- drop table if exists public.review_self_answers, public.review_self_links, public.review_evaluations,
--   public.review_reviewers, public.review_forms, public.review_settings;
-- drop function if exists clique_obras_private.review_form_for_role_v460(uuid,text);
-- drop function if exists clique_obras_private.review_can_see_crew_v460(uuid,text);
-- drop function if exists clique_obras_private.review_leader_crew_v460(uuid);
-- drop function if exists clique_obras_private.review_default_criteria_v460();
-- drop function if exists clique_obras_private.review_scores_v460(jsonb,jsonb);
-- drop function if exists clique_obras_private.review_answers_valid_v460(jsonb,jsonb);
-- drop function if exists clique_obras_private.review_criteria_valid_v460(jsonb);
-- drop function if exists clique_obras_private.review_cycle_of_v460(date);
-- commit;
