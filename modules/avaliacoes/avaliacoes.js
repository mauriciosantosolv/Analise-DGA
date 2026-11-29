/**
 * Módulo Avaliação de desempenho (avaliacoes.js) - v4.6.0
 *
 * Responsabilidades:
 * - avaliação do líder (formulário em etapas, notas de 0 a 4);
 * - autoavaliação do colaborador por link de uso único (360º);
 * - painel com gráficos, ficha do colaborador e enquadramento para cargos e
 *   salários;
 * - configuração do administrador (chaves, pesos, formulários, avaliadores).
 *
 * Isolamento (não nocivo ao restante do sistema):
 * - dados SOMENTE nas tabelas review_* (Supabase), lidas/gravadas por
 *   Cloud.reviewSelect / Cloud.reviewRpc. Nada vai para app_records, para a
 *   fila offline ou para o IndexedDB;
 * - sem a nuvem, ou sem o SQL da v4.6.0 aplicado, o menu simplesmente não
 *   aparece e nenhuma outra tela muda;
 * - permissão decidida no banco (RLS + funções). A tela só esconde o que o
 *   banco já recusaria.
 */

const Reviews = {
  BANDS:[
    {min:3.5,label:'Destaque',tag:'tag-green',color:'#2f9e7f'},
    {min:2.75,label:'Adequado',tag:'tag-blue',color:'#2e67ff'},
    {min:2,label:'Em desenvolvimento',tag:'tag-amber',color:'#ff6c35'},
    {min:0,label:'Abaixo do esperado',tag:'tag-red',color:'#d93a2b'}
  ],
  SCALE:[[4,'Ótimo'],[3,'Bom'],[2,'Regular'],[1,'Baixo'],[0,'Não se aplica']],
  RECOMMENDATIONS:['Indicar para progressão de nível','Manter no nível atual','Indicar para treinamento','Acompanhamento próximo'],
  STATUS:{
    draft:['Rascunho','tag-gray'],
    submitted:['Aguardando validação','tag-amber'],
    validated:['Validada','tag-green'],
    returned:['Devolvida','tag-red']
  },
  GROUPS:[['comportamental','Fatores comportamentais'],['operacional','Fatores operacionais']],
  ctx:null,
  ctxError:'',
  ctxAt:0,
  data:null,
  dataError:'',
  loadingPromise:null,

  cloudOn(){ return typeof Cloud!=='undefined' && typeof Cloud.active==='function' && Cloud.active() && typeof Cloud.reviewRpc==='function'; },
  async loadContext(){
    if(!this.cloudOn()){ this.ctx=null; this.ctxError='local'; return null; }
    try{
      const ctx=await Cloud.reviewRpc('clique_obras_review_context');
      this.ctx=ctx&&ctx.installed?ctx:null;
      this.ctxError=this.ctx?'':'not_installed';
    }catch(err){
      this.ctx=null;
      const msg=String(err&&err.message||err||'');
      this.ctxError=(err&&err.status===404)||/clique_obras_review_context|schema cache|does not exist/i.test(msg)?'not_installed':msg;
    }
    this.ctxAt=Date.now();
    return this.ctx;
  },
  async maybeRefreshContext(){
    if(Date.now()-this.ctxAt<300000) return this.ctx;
    return this.loadContext();
  },
  installed(){ return !!(this.ctx&&this.ctx.installed); },
  isAdmin(){ return !!(this.ctx&&this.ctx.isAdmin); },
  isReviewer(){ return !!(this.ctx&&this.ctx.isReviewer); },
  settings(){ return (this.ctx&&this.ctx.settings)||{}; },
  forms(){ return Array.isArray(this.ctx&&this.ctx.forms)?this.ctx.forms:[]; },
  canOpen(){ return this.cloudOn() && this.installed() && (this.isAdmin()||this.isReviewer()); },
  selfReviewOn(){ const s=this.settings(); return !!(s.enabled&&s.self_review_enabled); },

  async loadData(force=false){
    if(this.data&&!force) return this.data;
    if(this.loadingPromise) return this.loadingPromise;
    this.loadingPromise=(async()=>{
      const [evaluations,selfAnswers,links,reviewers]=await Promise.all([
        Cloud.reviewSelect('review_evaluations','select=*&order=review_date.desc,created_at.desc'),
        Cloud.reviewSelect('review_self_answers','select=*&order=submitted_at.desc'),
        Cloud.reviewSelect('review_self_links','select=id,crew_id,crew_name,cycle,created_at,expires_at,used_at,revoked_at&order=created_at.desc'),
        this.isAdmin()?Cloud.reviewSelect('review_reviewers','select=*'):Promise.resolve([])
      ]);
      this.data={evaluations,selfAnswers,links,reviewers,at:Date.now()};
      this.dataError='';
      return this.data;
    })();
    try{ return await this.loadingPromise; }
    catch(err){ this.dataError=String(err&&err.message||err); throw err; }
    finally{ this.loadingPromise=null; }
  },
  async reload(){ await this.loadContext(); await this.loadData(true); },

  today(){ return typeof U.isoDate==='function'?U.isoDate(new Date()):new Date().toISOString().slice(0,10); },
  cycleOf(date){
    const d=String(date||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    return `${d.slice(0,4)}-${Number(d.slice(5,7))<=6?1:2}`;
  },
  currentCycle(){ return this.cycleOf(this.today()); },
  previousCycle(cycle){
    const m=String(cycle||'').match(/^(\d{4})-([12])$/);
    if(!m) return '';
    return m[2]==='2'?`${m[1]}-1`:`${Number(m[1])-1}-2`;
  },
  cycleLabel(cycle){ const m=String(cycle||'').match(/^(\d{4})-([12])$/); return m?`${m[2]}º semestre ${m[1]}`:'—'; },
  cycleShort(cycle){ const m=String(cycle||'').match(/^(\d{4})-([12])$/); return m?`${m[2]}º sem ${m[1]}`:'—'; },
  num(value){ if(value===null||value===undefined||value==='') return null; const n=Number(value); return Number.isFinite(n)?n:null; },
  fmt(value,digits=2){ const n=this.num(value); return n==null?'—':n.toFixed(digits).replace('.',','); },
  pct(value){ const n=this.num(value); return n==null?'—':`${Math.round(n/4*100)}%`; },
  band(score){ const n=this.num(score); return n==null?null:this.BANDS.find(b=>n>=b.min)||null; },
  bandTag(score){ const b=this.band(score); return b?`<span class="tag ${b.tag}">${b.label}</span>`:'<span class="tag tag-gray">Sem nota</span>'; },
  statusTag(status){ const s=this.STATUS[status]||[status||'—','tag-gray']; return `<span class="tag ${s[1]}">${U.esc(s[0])}</span>`; },
  counted(ev){ return !!ev&&(ev.status==='submitted'||ev.status==='validated'); },

  // mesma regra do banco (review_scores_v460): média dos itens de 1 a 4
  scores(criteria,answers){
    const list=Array.isArray(criteria)?criteria:[];
    const ans=answers&&typeof answers==='object'?answers:{};
    const avg=values=>values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length*100)/100:null;
    const valid=list.map(c=>({group:c.group,v:Number(ans[c.id])})).filter(x=>Number.isInteger(x.v)&&x.v>=1&&x.v<=4);
    return {
      score:avg(valid.map(x=>x.v)),
      behavioral:avg(valid.filter(x=>x.group==='comportamental').map(x=>x.v)),
      operational:avg(valid.filter(x=>x.group==='operacional').map(x=>x.v)),
      answered:list.filter(c=>Object.prototype.hasOwnProperty.call(ans,c.id)).length,
      total:list.length
    };
  },
  weight(){ const w=Number(this.settings().leader_weight); return Number.isFinite(w)?Math.min(100,Math.max(0,w)):70; },
  score360(leader,self){
    const l=this.num(leader), s=this.num(self);
    if(l==null) return null;
    if(s==null) return l;
    const w=this.weight()/100;
    return Math.round((l*w+s*(1-w))*100)/100;
  },
  evaluations(){ return (this.data&&this.data.evaluations)||[]; },
  selfAnswers(){ return (this.data&&this.data.selfAnswers)||[]; },
  links(){ return (this.data&&this.data.links)||[]; },
  evalFor(crewId,cycle){ return this.evaluations().find(e=>String(e.crew_id)===String(crewId)&&e.cycle===cycle)||null; },
  selfFor(crewId,cycle){ return this.selfAnswers().find(a=>String(a.crew_id)===String(crewId)&&a.cycle===cycle)||null; },
  framingScore(ev){
    if(!ev) return null;
    if(this.settings().framing_source==='360'){
      const self=this.selfFor(ev.crew_id,ev.cycle);
      return this.score360(ev.score,self?self.score:null);
    }
    return this.num(ev.score);
  },
  suggestion(current,previous){
    const c=this.num(current), p=this.num(previous);
    if(c==null) return {label:'Sem nota',tag:'tag-gray'};
    if(c>=3.5&&p!=null&&p>=3.5) return {label:'Elegível à progressão',tag:'tag-green'};
    if(c>=3.5) return {label:'Destaque (confirmar no próximo ciclo)',tag:'tag-green'};
    if(c>=2.75) return {label:'Manter',tag:'tag-blue'};
    if(c>=2) return {label:'Plano de desenvolvimento',tag:'tag-amber'};
    return {label:'Acompanhamento próximo',tag:'tag-red'};
  },
  linkState(crewId,cycle){
    if(this.selfFor(crewId,cycle)) return {key:'answered',label:'Respondida',tag:'tag-green'};
    const link=this.links().find(l=>String(l.crew_id)===String(crewId)&&l.cycle===cycle);
    if(!link) return {key:'none',label:'Não enviado',tag:'tag-gray'};
    if(link.used_at) return {key:'answered',label:'Respondida',tag:'tag-green',link};
    if(link.revoked_at) return {key:'revoked',label:'Link cancelado',tag:'tag-gray',link};
    if(new Date(link.expires_at).getTime()<Date.now()) return {key:'expired',label:'Link vencido',tag:'tag-red',link};
    return {key:'open',label:'Link enviado',tag:'tag-blue',link};
  },
  isInactive(employee){
    if(typeof Views!=='undefined'&&Views.colaboradores&&typeof Views.colaboradores.isInactive==='function')
      return Views.colaboradores.isInactive(employee);
    return !!employee&&employee.active===false;
  },
  // colaboradores que este usuário pode avaliar
  crewAll(){
    if(this.isAdmin()&&typeof RDO!=='undefined'&&typeof RDO.crewMembers==='function')
      return RDO.crewMembers().map(x=>({id:String(x.id),name:x.name||'',registration:x.registration||'',internalRole:x.internalRole||'',active:x.active,inactiveSince:x.inactiveSince||''}));
    return (this.ctx&&Array.isArray(this.ctx.team)?this.ctx.team:[]).map(x=>({...x,id:String(x.id)}));
  },
  crewList(){
    return this.crewAll().filter(x=>!this.isInactive(x)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));
  },
  crewName(id){
    const crew=this.crewAll().find(x=>x.id===String(id));
    if(crew) return crew.name;
    const ev=this.evaluations().find(e=>String(e.crew_id)===String(id));
    if(ev) return ev.crew_name;
    const self=this.selfAnswers().find(a=>String(a.crew_id)===String(id));
    return self?self.crew_name:'Colaborador';
  },
  formFor(role){
    const forms=this.forms();
    const key=U.norm(role||'');
    return forms.find(f=>!f.is_default&&Array.isArray(f.roles)&&f.roles.some(r=>U.norm(r)===key))
      ||forms.find(f=>f.is_default)||forms[0]||null;
  },
  linkUrl(token){
    const base=`${location.origin}${location.pathname.replace(/[^/]*$/,'')}`;
    return `${base}autoavaliacao.html#t=${encodeURIComponent(token)}`;
  },
  initials(name){ return typeof U.initials==='function'?U.initials(name||'CO'):String(name||'CO').slice(0,2).toUpperCase(); },
  errorText(err){ return U.esc(String(err&&err.message||err||'Erro desconhecido')); }
};

Views.avaliacoes={
  title:'Avaliações de desempenho',
  tab:'',
  cycle:'',
  status:'todas',
  query:'',
  crewId:'',
  fbFilter:'todos',
  draft:null,

  defaultTab(){ return Reviews.isAdmin()?'lista':'equipe'; },
  tabs(){
    return Reviews.isAdmin()
      ?[['lista','Avaliações','clipboard-list'],['painel','Painel','bar-chart-3'],['equipe','Equipes e links','link'],['config','Configurações','settings']]
      :[['equipe','Minha equipe','users'],['lista','Minhas avaliações','clipboard-list']];
  },
  cycles(){
    const set=new Set([Reviews.currentCycle()]);
    Reviews.evaluations().forEach(e=>set.add(e.cycle));
    Reviews.selfAnswers().forEach(a=>set.add(a.cycle));
    return [...set].filter(Boolean).sort().reverse();
  },
  shell(inner){
    return `<div class="rv-page">${inner}</div>`;
  },
  render(){
    const c=$c();
    if(!Reviews.cloudOn()){
      c.innerHTML=this.shell('<div class="card empty"><i data-lucide="cloud-off"></i><br>A avaliação de desempenho funciona com a nuvem conectada.</div>');
      return U.icons();
    }
    if(!Reviews.installed()){
      const missing=Reviews.ctxError==='not_installed';
      c.innerHTML=this.shell(`<div class="card empty"><i data-lucide="${missing?'database':'alert-triangle'}"></i><br>${missing
        ?'Falta aplicar no Supabase o SQL da v4.6.0 (<b>ATUALIZACAO-v4.6.0-AVALIACAO-DESEMPENHO.sql</b>).'
        :`Não foi possível carregar a avaliação de desempenho: ${U.esc(Reviews.ctxError)}`}
        <br><br><button class="btn btn-ghost" onclick="Views.avaliacoes.retry()"><i data-lucide="refresh-cw"></i>Tentar novamente</button></div>`);
      return U.icons();
    }
    if(!Reviews.canOpen()){
      c.innerHTML=this.shell('<div class="card empty"><i data-lucide="lock"></i><br>Seu usuário não está habilitado para avaliar colaboradores.</div>');
      return U.icons();
    }
    if(!Reviews.data){
      c.innerHTML=this.shell(Reviews.dataError
        ?`<div class="card empty"><i data-lucide="alert-triangle"></i><br>Não foi possível carregar as avaliações: ${U.esc(Reviews.dataError)}<br><br><button class="btn btn-ghost" onclick="Views.avaliacoes.retry()"><i data-lucide="refresh-cw"></i>Tentar novamente</button></div>`
        :'<div class="card empty"><i data-lucide="loader"></i><br>Carregando avaliações…</div>');
      U.icons();
      if(!Reviews.dataError) Reviews.loadData().then(()=>{ if(State.view==='avaliacoes') this.render(); }).catch(()=>{ if(State.view==='avaliacoes') this.render(); });
      return;
    }
    const tabs=this.tabs();
    if(!tabs.some(([key])=>key===this.tab)) this.tab=this.defaultTab();
    if(!this.cycle) this.cycle=Reviews.currentCycle();
    const s=Reviews.settings();
    const off=Reviews.isAdmin()&&!s.enabled
      ?'<div class="rv-note warn"><i data-lucide="power"></i><span><b>Módulo desligado.</b> Só proprietário e administradores veem esta tela. Ligue em Configurações quando quiser liberar para os líderes.</span></div>':'';
    const body=this.crewId?this.fichaMarkup(this.crewId):this.tabMarkup();
    c.innerHTML=this.shell(`
      <div class="toolbar rv-toolbar">
        <div class="rv-title"><h2>${this.crewId?'Desempenho do colaborador':'Ciclo '+U.esc(Reviews.cycleLabel(this.cycle))}</h2>
          <small>${this.crewId?U.esc(Reviews.crewName(this.crewId)):'Notas de 0 a 4 · Não se aplica fica fora da média'}</small></div>
        <div class="spacer"></div>
        ${this.crewId?'<button class="btn btn-ghost" onclick="Views.avaliacoes.closeFicha()"><i data-lucide="arrow-left"></i>Voltar</button>':''}
        <label class="rv-cycle">Ciclo<select id="rv-cycle">${this.cycles().map(cy=>`<option value="${cy}" ${cy===this.cycle?'selected':''}>${U.esc(Reviews.cycleLabel(cy))}</option>`).join('')}</select></label>
        <button class="btn btn-primary" onclick="Views.avaliacoes.form('',Views.avaliacoes.crewId||'')"><i data-lucide="plus"></i>Nova avaliação</button>
      </div>
      ${off}
      ${this.crewId?'':`<div class="tabs rv-tabs" role="tablist">${tabs.map(([key,label,icon])=>`<button class="tab ${key===this.tab?'active':''}" role="tab" aria-selected="${key===this.tab}" data-rv-tab="${key}"><i data-lucide="${icon}"></i>${label}</button>`).join('')}</div>`}
      <div class="rv-body">${body}</div>`);
    this.bind();
    if(!this.crewId&&this.tab==='painel') this.drawCharts();
    if(!this.crewId&&this.tab==='config') this.loadReviewers();
    U.icons();
  },
  async retry(){
    UI.loading(true,'Carregando avaliações…');
    try{ await Reviews.loadContext(); Reviews.data=null; Reviews.dataError=''; if(typeof App!=='undefined') App.applyNavigationPermissions(); }
    finally{ UI.loading(false); }
    this.render();
  },
  bind(){
    document.querySelectorAll('[data-rv-tab]').forEach(b=>b.onclick=()=>{ this.tab=b.dataset.rvTab; this.render(); });
    const cycle=document.getElementById('rv-cycle');
    if(cycle) cycle.onchange=()=>{ this.cycle=cycle.value; this.render(); };
    document.querySelectorAll('[data-rv-status]').forEach(b=>b.onclick=()=>{ this.status=b.dataset.rvStatus; this.render(); });
    document.querySelectorAll('[data-rv-fb]').forEach(b=>b.onclick=()=>{ this.fbFilter=b.dataset.rvFb; this.render(); });
    const search=document.getElementById('rv-search');
    if(search) search.oninput=U.debounce(()=>{
      this.query=search.value; this.render();
      const next=document.getElementById('rv-search');
      if(next){ next.focus(); next.setSelectionRange(next.value.length,next.value.length); }
    },200);
    document.querySelectorAll('[data-rv-open]').forEach(el=>el.onclick=()=>this.detail(el.dataset.rvOpen));
    document.querySelectorAll('[data-rv-ficha]').forEach(el=>el.onclick=event=>{ event.stopPropagation(); this.openFicha(el.dataset.rvFicha); });
    document.querySelectorAll('[data-rv-toggle]').forEach(el=>el.onchange=()=>this.saveToggle(el.dataset.rvToggle,el.checked));
    const cfgSave=document.getElementById('rv-cfg-save');
    if(cfgSave) cfgSave.onclick=()=>this.saveSettings();
  },
  openFicha(crewId){ this.crewId=String(crewId||''); App.render({resetScroll:true}); },
  closeFicha(){ this.crewId=''; App.render({resetScroll:true}); },

  tabMarkup(){
    if(this.tab==='painel') return this.panelMarkup();
    if(this.tab==='equipe') return this.teamMarkup();
    if(this.tab==='config') return this.configMarkup();
    return this.listMarkup();
  },

  /* ---------------- Lista ---------------- */
  listMarkup(){
    const cycle=this.cycle;
    const all=Reviews.evaluations().filter(e=>e.cycle===cycle);
    const counted=all.filter(e=>Reviews.counted(e));
    const avg=counted.length?counted.reduce((s,e)=>s+(Reviews.num(e.score)||0),0)/counted.length:null;
    const crew=Reviews.crewList();
    const evaluatedIds=new Set(all.map(e=>String(e.crew_id)));
    const missing=crew.filter(x=>!evaluatedIds.has(x.id)).length;
    const q=U.norm(this.query);
    const byStatus={todas:all.length,draft:0,submitted:0,validated:0,returned:0};
    all.forEach(e=>{ byStatus[e.status]=(byStatus[e.status]||0)+1; });
    const rows=all.filter(e=>this.status==='todas'||e.status===this.status)
      .filter(e=>!q||U.norm(`${e.crew_name} ${e.crew_role} ${e.crew_registration} ${e.evaluator_name} ${e.project_label}`).includes(q));
    const chips=[['todas','Todas'],['draft','Rascunho'],['submitted','Aguardando'],['validated','Validada'],['returned','Devolvida']];
    return `
      <div class="rv-kpis">
        <div class="rv-kpi"><span>Avaliados no ciclo</span><b>${evaluatedIds.size} <small>de ${crew.length} ativos</small></b><i class="rv-meter"><i style="width:${crew.length?Math.min(100,Math.round(evaluatedIds.size/crew.length*100)):0}%"></i></i></div>
        <div class="rv-kpi"><span>Nota média</span><b>${Reviews.fmt(avg)} <small>/ 4 · ${Reviews.pct(avg)}</small></b><small>enviadas e validadas</small></div>
        <div class="rv-kpi"><span>Aguardando validação</span><b>${byStatus.submitted||0}</b><small>enviadas pelos líderes</small></div>
        <div class="rv-kpi"><span>Sem avaliação</span><b class="${missing?'rv-warn-text':''}">${missing}</b><small>colaboradores ativos</small></div>
      </div>
      <div class="rdo-filter-panel rv-filter">
        <div class="rdo-search"><i data-lucide="search"></i><input id="rv-search" type="search" value="${U.esc(this.query)}" placeholder="Buscar colaborador, função, líder ou obra" aria-label="Buscar avaliações"></div>
        <div class="rdo-filter-chips">${chips.map(([key,label])=>`<button type="button" class="${this.status===key?'active':''}" data-rv-status="${key}">${label}<span>${byStatus[key]||0}</span></button>`).join('')}</div>
      </div>
      <div class="rv-list">${rows.map(e=>this.rowMarkup(e)).join('')||'<div class="card empty"><i data-lucide="clipboard-list"></i><br>Nenhuma avaliação neste filtro.</div>'}</div>`;
  },
  rowMarkup(e){
    const score=Reviews.num(e.score);
    const link=Reviews.linkState(e.crew_id,e.cycle);
    return `<button type="button" class="rv-row" data-rv-open="${U.esc(e.id)}">
      <span class="rv-date"><b>${String(e.review_date||'').slice(8,10)||'—'}</b><small>${U.esc(U.date(e.review_date))}</small></span>
      <span class="rv-who"><span class="avatar-ph">${U.esc(Reviews.initials(e.crew_name))}</span><span><b>${U.esc(e.crew_name||'Colaborador')}</b><small>${e.crew_registration?`Mat. ${U.esc(e.crew_registration)} · `:''}${U.esc(e.crew_role||'Sem função')}</small></span></span>
      <span class="rv-meta"><small>Líder: <b>${U.esc(e.evaluator_name||'—')}</b></small><small>${U.esc(e.project_label||'Sem obra')}</small></span>
      <span class="rv-score"><span><b>${Reviews.fmt(score)}</b> / 4 · ${Reviews.pct(score)}</span><i class="rv-meter"><i style="width:${score==null?0:Math.round(score/4*100)}%;background:${score!=null&&score<2.75?'var(--destructive)':'var(--blue)'}"></i></i></span>
      <span class="rv-auto"><small>Autoavaliação</small><span class="tag ${link.tag}">${link.label}</span></span>
      <span class="rv-band">${Reviews.bandTag(score)}</span>
      <span class="rv-status">${Reviews.statusTag(e.status)}</span>
    </button>`;
  },

  /* ---------------- Equipe e links ---------------- */
  teamMarkup(){
    const cycle=this.cycle;
    const q=U.norm(this.query);
    const crew=Reviews.crewList().filter(x=>!q||U.norm(`${x.name} ${x.registration} ${x.internalRole}`).includes(q));
    const done=Reviews.crewList().filter(x=>{ const e=Reviews.evalFor(x.id,cycle); return e&&Reviews.counted(e); }).length;
    const total=Reviews.crewList().length;
    const selfOn=Reviews.selfReviewOn();
    const isCurrent=cycle===Reviews.currentCycle();
    return `
      <div class="rv-team-head card">
        <div><b>${Reviews.isAdmin()?'Colaboradores ativos':'Minha equipe'}</b><small>${done} de ${total} avaliados no ${U.esc(Reviews.cycleShort(cycle))}</small></div>
        <i class="rv-meter"><i style="width:${total?Math.round(done/total*100):0}%"></i></i>
        ${selfOn?'':'<small class="rv-muted">Autoavaliação por link desligada pelo administrador.</small>'}
        ${selfOn&&!isCurrent?'<small class="rv-muted">Links de autoavaliação só são gerados para o ciclo atual.</small>':''}
      </div>
      <div class="rdo-filter-panel rv-filter"><div class="rdo-search"><i data-lucide="search"></i><input id="rv-search" type="search" value="${U.esc(this.query)}" placeholder="Buscar por nome, matrícula ou função" aria-label="Buscar colaboradores"></div><span class="rv-muted">${crew.length} colaborador(es)</span></div>
      <div class="rv-team">${crew.map(x=>{
        const ev=Reviews.evalFor(x.id,cycle);
        const link=Reviews.linkState(x.id,cycle);
        const lead=!ev?['Pendente','tag-gray']:(Reviews.STATUS[ev.status]||['—','tag-gray']);
        const canEdit=!ev||['draft','returned'].includes(ev.status);
        const evalLabel=!ev?'Avaliar':canEdit?'Continuar':'Ver avaliação';
        const evalAction=!ev?`Views.avaliacoes.form('',${U.jsArg(x.id)})`:canEdit?`Views.avaliacoes.form(${U.jsArg(ev.id)})`:`Views.avaliacoes.detail(${U.jsArg(ev.id)})`;
        const linkLabel=link.key==='answered'?'Ver autoavaliação':link.key==='open'?'Reenviar link':'Enviar link';
        const linkAction=link.key==='answered'?`Views.avaliacoes.selfDetail(${U.jsArg(x.id)},${U.jsArg(cycle)})`:`Views.avaliacoes.sendLink(${U.jsArg(x.id)})`;
        const linkDisabled=link.key!=='answered'&&(!selfOn||!isCurrent);
        return `<article class="rv-member">
          <div class="rv-member-who"><span class="avatar-ph">${U.esc(Reviews.initials(x.name))}</span><span><b>${U.esc(x.name||'Colaborador')}</b><small>${x.registration?`Mat. ${U.esc(x.registration)} · `:''}${U.esc(x.internalRole||'Sem função')}</small></span>
            <button type="button" class="icon-btn" data-rv-ficha="${U.esc(x.id)}" title="Ficha de desempenho" aria-label="Ficha de desempenho de ${U.esc(x.name||'colaborador')}"><i data-lucide="line-chart"></i></button></div>
          <div class="rv-member-tags"><span class="tag ${lead[1]}">Líder: ${U.esc(lead[0])}</span><span class="tag ${link.tag}">Auto: ${U.esc(link.label)}</span>${ev&&Reviews.num(ev.score)!=null?`<span class="tag tag-gray">Nota ${Reviews.fmt(ev.score)}</span>`:''}</div>
          <div class="rv-member-actions">
            <button type="button" class="btn btn-primary" onclick="${evalAction}">${evalLabel}</button>
            <button type="button" class="btn btn-ghost" onclick="${linkAction}" ${linkDisabled?'disabled':''}>${linkLabel}</button>
          </div>
        </article>`;
      }).join('')||'<div class="card empty"><i data-lucide="users"></i><br>Nenhum colaborador nesta lista.</div>'}</div>`;
  },

  /* ---------------- Painel ---------------- */
  panelStats(cycle){
    const evs=Reviews.evaluations().filter(e=>e.cycle===cycle&&Reviews.counted(e));
    const selfs=Reviews.selfAnswers().filter(a=>a.cycle===cycle);
    const avg=list=>list.length?Math.round(list.reduce((a,b)=>a+b,0)/list.length*100)/100:null;
    const leader=avg(evs.map(e=>Reviews.num(e.score)).filter(v=>v!=null));
    const self=avg(selfs.map(a=>Reviews.num(a.score)).filter(v=>v!=null));
    const s360=avg(evs.map(e=>{ const a=Reviews.selfFor(e.crew_id,cycle); return Reviews.score360(e.score,a?a.score:null); }).filter(v=>v!=null));
    // média por critério (pelo título, para juntar formulários diferentes)
    const crit=new Map();
    evs.forEach(e=>(e.criteria||[]).forEach(c=>{
      const v=Number((e.answers||{})[c.id]);
      if(!(v>=1&&v<=4)) return;
      const key=U.norm(c.title);
      const row=crit.get(key)||{title:c.title,group:c.group,sum:0,n:0,selfSum:0,selfN:0};
      row.sum+=v; row.n++;
      crit.set(key,row);
    }));
    selfs.forEach(a=>(a.criteria||[]).forEach(c=>{
      const v=Number((a.answers||{})[c.id]);
      if(!(v>=1&&v<=4)) return;
      const key=U.norm(c.title);
      const row=crit.get(key)||{title:c.title,group:c.group,sum:0,n:0,selfSum:0,selfN:0};
      row.selfSum+=v; row.selfN++;
      crit.set(key,row);
    }));
    const criteria=[...crit.values()].map(r=>({...r,avg:r.n?Math.round(r.sum/r.n*100)/100:null,selfAvg:r.selfN?Math.round(r.selfSum/r.selfN*100)/100:null}))
      .sort((a,b)=>(a.group===b.group?0:a.group==='comportamental'?-1:1));
    const bands=Reviews.BANDS.map(b=>({...b,count:0}));
    evs.forEach(e=>{ const b=Reviews.band(Reviews.framingScore(e)); if(b) bands.find(x=>x.label===b.label).count++; });
    return {evs,selfs,leader,self,s360,criteria,bands};
  },
  panelMarkup(){
    const cycle=this.cycle;
    const st=this.panelStats(cycle);
    const prev=Reviews.previousCycle(cycle);
    const prevStats=this.panelStats(prev);
    const delta=st.leader!=null&&prevStats.leader!=null?Math.round((st.leader-prevStats.leader)*100)/100:null;
    const scored=st.criteria.filter(c=>c.avg!=null);
    const weakest=scored.slice().sort((a,b)=>a.avg-b.avg)[0];
    const eligible=st.evs.filter(e=>{ const p=Reviews.evalFor(e.crew_id,prev); return Reviews.suggestion(Reviews.framingScore(e),p&&Reviews.counted(p)?Reviews.framingScore(p):null).label==='Elegível à progressão'; }).length;
    const total=st.evs.length||0;
    const gaps=scored.filter(c=>c.selfAvg!=null).map(c=>({...c,gap:Math.round((c.selfAvg-c.avg)*100)/100})).sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap)).slice(0,3);
    const framingRows=st.evs.slice().sort((a,b)=>(Reviews.framingScore(b)||0)-(Reviews.framingScore(a)||0));
    const fb=this.feedbackItems(cycle);
    const w=Reviews.weight();
    return `
      <div class="rv-kpis">
        <div class="rv-kpi"><span>Nota média da equipe (líder)</span><b>${Reviews.fmt(st.leader)} <small>/ 4</small></b><small class="${delta==null?'':delta>=0?'rv-good-text':'rv-warn-text'}">${delta==null?`${total} avaliação(ões) no ciclo`:`${delta>=0?'+':''}${Reviews.fmt(delta)} sobre o ${U.esc(Reviews.cycleShort(prev))}`}</small></div>
        <div class="rv-kpi"><span>Nota 360º</span><b>${Reviews.fmt(st.s360)} <small>/ 4</small></b><small>líder ${w}% + autoavaliação ${100-w}%</small></div>
        <div class="rv-kpi"><span>Critério mais fraco</span><b class="rv-kpi-text">${weakest?U.esc(weakest.title):'—'}</b><small class="${weakest&&weakest.avg<2.75?'rv-warn-text':''}">${weakest?`média ${Reviews.fmt(weakest.avg)}`:'sem dados'}</small></div>
        <div class="rv-kpi"><span>Elegíveis à progressão</span><b>${eligible}</b><small>Destaque em 2 ciclos seguidos</small></div>
      </div>
      <div class="rv-grid-2">
        <section class="card rv-card"><h3>Média por critério</h3>
          ${scored.map(c=>`<div class="rv-bar-row"><span class="${c.avg<2.75?'rv-warn-text':''}" title="${U.esc(c.title)}">${U.esc(c.title)}</span><i class="rv-bar"><i style="width:${Math.round(c.avg/4*100)}%;background:${c.avg<2.75?'var(--destructive)':c.group==='comportamental'?'var(--blue)':'var(--secondary)'}"></i></i><b>${Reviews.fmt(c.avg)}</b></div>`).join('')||'<div class="empty">Sem avaliações enviadas neste ciclo.</div>'}
          <div class="rv-legend"><span><i style="background:var(--blue)"></i>Comportamental</span><span><i style="background:var(--secondary)"></i>Operacional</span><span><i style="background:var(--destructive)"></i>Abaixo de 2,75</span></div>
        </section>
        <div class="rv-stack">
          <section class="card rv-card"><h3>Distribuição por faixa <small>· ${total} avaliado(s)</small></h3>
            <div class="rv-dist">${st.bands.filter(b=>b.count).map(b=>`<i style="flex:${b.count};background:${b.color}" title="${b.label}: ${b.count}"></i>`).join('')||'<i style="flex:1;background:var(--surface2)"></i>'}</div>
            <div class="rv-dist-legend">${st.bands.map(b=>`<span><i style="background:${b.color}"></i><b>${b.count}</b> ${b.label}</span>`).join('')}</div>
          </section>
          <section class="card rv-card"><h3>Percepção 360º <small>· ${st.selfs.length} autoavaliação(ões)</small></h3>
            <div class="rv-triple"><span><small>Líder</small><b>${Reviews.fmt(st.leader)}</b></span><span><small>Autoavaliação</small><b>${Reviews.fmt(st.self)}</b></span><span class="hl"><small>Nota 360º</small><b>${Reviews.fmt(st.s360)}</b></span></div>
            <small class="rv-muted"><b>Maiores diferenças (auto × líder)</b></small>
            ${gaps.map(g=>`<div class="rv-gap"><span>${U.esc(g.title)}</span><small>${Reviews.fmt(g.selfAvg)} × ${Reviews.fmt(g.avg)}</small><b class="${g.gap>0?'rv-warn-text':'rv-good-text'}">${g.gap>0?'+':''}${Reviews.fmt(g.gap)}</b></div>`).join('')||'<small class="rv-muted">Aparece quando houver líder e autoavaliação no mesmo ciclo.</small>'}
          </section>
        </div>
      </div>
      <section class="card rv-card">
        <div class="rv-card-head"><h3>Evolução da nota média</h3><span class="rv-legend"><span><i class="line"></i>Avaliação do líder</span><span><i class="dash"></i>Autoavaliação</span></span></div>
        <div class="rv-chart"><canvas id="rv-evolution" aria-label="Evolução da nota média por ciclo"></canvas></div>
      </section>
      <section class="card rv-card">
        <div class="rv-card-head"><h3>Enquadramento para cargos e salários</h3><span class="rv-muted">Usa ${Reviews.settings().framing_source==='360'?'a nota 360º':'a nota do líder'} · sugestão do sistema, a decisão é do RH</span></div>
        <div class="table-wrap"><div class="table-scroll"><table>
          <thead><tr><th>Colaborador</th><th>Função</th><th class="num">Nota ciclo</th><th class="num">Média 2 ciclos</th><th>Recomendação do líder</th><th>Sugestão</th></tr></thead>
          <tbody>${framingRows.map(e=>{
            const cur=Reviews.framingScore(e);
            const p=Reviews.evalFor(e.crew_id,prev);
            const pScore=p&&Reviews.counted(p)?Reviews.framingScore(p):null;
            const two=pScore!=null&&cur!=null?Math.round((cur+pScore)/2*100)/100:null;
            const sug=Reviews.suggestion(cur,pScore);
            return `<tr class="clickable" data-rv-ficha="${U.esc(e.crew_id)}"><td><b>${U.esc(e.crew_name)}</b></td><td>${U.esc(e.crew_role||'—')}</td><td class="num">${Reviews.fmt(cur)}</td><td class="num">${Reviews.fmt(two)}</td><td>${U.esc(e.recommendation||'—')}</td><td><span class="tag ${sug.tag}">${U.esc(sug.label)}</span></td></tr>`;
          }).join('')||'<tr><td colspan="6"><div class="empty">Sem avaliações enviadas neste ciclo.</div></td></tr>'}</tbody>
        </table></div></div>
      </section>
      <section class="card rv-card">
        <div class="rv-card-head"><h3>Feedbacks recolhidos <small>· ${fb.length}</small></h3>
          <div class="rdo-filter-chips">${[['todos','Todos'],['lider','Do líder'],['auto','Autoavaliação']].map(([k,l])=>`<button type="button" class="${this.fbFilter===k?'active':''}" data-rv-fb="${k}">${l}</button>`).join('')}</div>
          <button class="btn btn-ghost btn-sm" onclick="Views.avaliacoes.exportExcel()"><i data-lucide="file-spreadsheet"></i>Exportar Excel</button></div>
        <div class="rv-fb-grid">${fb.filter(f=>this.fbFilter==='todos'||f.kind===this.fbFilter).map(f=>`<article class="rv-fb">
          <span class="rv-fb-head"><b>${U.esc(f.name)}</b><small>${U.esc(f.date)}</small></span>
          <span><b class="rv-good-text">${f.kind==='auto'?'Faz de melhor':'Pontos fortes'}:</b> ${U.esc(f.good||'—')}</span>
          <span><b class="rv-warn-text">${f.kind==='auto'?'Quer melhorar':'A desenvolver'}:</b> ${U.esc(f.dev||'—')}</span>
          ${f.extra?`<span class="rv-muted">${U.esc(f.extra)}</span>`:''}
          <small class="rv-muted">${U.esc(f.by)}</small>
        </article>`).join('')||'<div class="empty">Nenhum feedback neste ciclo.</div>'}</div>
      </section>`;
  },
  feedbackItems(cycle){
    const out=[];
    Reviews.evaluations().filter(e=>e.cycle===cycle&&Reviews.counted(e)).forEach(e=>out.push({
      kind:'lider',name:e.crew_name,date:U.date(e.review_date),good:e.strengths,dev:e.improvements,
      extra:[e.action_plan?`Plano: ${e.action_plan}`:'',e.employee_comment?`Comentário do colaborador: ${e.employee_comment}`:''].filter(Boolean).join(' · '),
      by:`Líder: ${e.evaluator_name||'—'}`,at:e.review_date}));
    Reviews.selfAnswers().filter(a=>a.cycle===cycle).forEach(a=>out.push({
      kind:'auto',name:a.crew_name,date:U.date(a.submitted_at),good:a.strengths,dev:a.improvements,
      extra:a.support_needed?`Apoio pedido: ${a.support_needed}`:'',by:'Autoavaliação (link)',at:a.submitted_at}));
    return out.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  },
  drawCharts(){
    const canvas=document.getElementById('rv-evolution');
    if(!canvas) return;
    const cycles=[...new Set([...Reviews.evaluations().filter(e=>Reviews.counted(e)).map(e=>e.cycle),...Reviews.selfAnswers().map(a=>a.cycle)])].filter(Boolean).sort().slice(-8);
    if(typeof Chart==='undefined'||!cycles.length){
      canvas.parentElement.innerHTML='<div class="empty">A evolução aparece quando houver avaliações enviadas.</div>';
      return;
    }
    const avg=list=>list.length?Math.round(list.reduce((a,b)=>a+b,0)/list.length*100)/100:null;
    const leader=cycles.map(c=>avg(Reviews.evaluations().filter(e=>e.cycle===c&&Reviews.counted(e)).map(e=>Reviews.num(e.score)).filter(v=>v!=null)));
    const self=cycles.map(c=>avg(Reviews.selfAnswers().filter(a=>a.cycle===c).map(a=>Reviews.num(a.score)).filter(v=>v!=null)));
    const dark=document.documentElement.getAttribute('data-theme')==='dark';
    const orange='#ff6c35';
    // eixo comeca perto do menor valor (sem achatar a linha), nunca abaixo de 0
    const values=[...leader,...self].filter(v=>v!=null);
    const yMin=values.length?Math.max(0,Math.floor((Math.min(...values)-.25)*2)/2):0;
    const gradient=context=>{
      const {chart}=context;
      const {ctx,chartArea}=chart;
      if(!chartArea) return 'rgba(255,108,53,.12)';
      const g=ctx.createLinearGradient(0,chartArea.top,0,chartArea.bottom);
      g.addColorStop(0,'rgba(255,108,53,.32)');
      g.addColorStop(1,'rgba(255,108,53,0)');
      return g;
    };
    try{
      Dash.charts.reviewEvolution=new Chart(canvas,{
        type:'line',
        data:{labels:cycles.map(c=>Reviews.cycleShort(c)),datasets:[
          {label:'Avaliação do líder',data:leader,borderColor:orange,backgroundColor:gradient,fill:'start',tension:.4,borderWidth:3,
            pointRadius:4,pointBackgroundColor:dark?'#0f0f0f':'#ffffff',pointBorderColor:orange,pointBorderWidth:2,spanGaps:true},
          {label:'Autoavaliação',data:self,borderColor:dark?'#8a90a6':'#9a9fab',borderDash:[6,6],borderWidth:2,fill:false,tension:.4,
            pointRadius:0,spanGaps:true}
        ]},
        options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},
          plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>` ${ctx.dataset.label}: ${Reviews.fmt(ctx.parsed.y)}`}}},
          scales:{y:{min:yMin,max:4,ticks:{stepSize:.5,callback:v=>String(v).replace('.',',')},grid:{color:dark?'rgba(255,255,255,.06)':'rgba(14,20,43,.06)',borderDash:[4,4]}},
            x:{grid:{display:false}}}}
      });
    }catch(err){ canvas.parentElement.innerHTML='<div class="empty">Não foi possível desenhar o gráfico.</div>'; }
  },
  exportExcel(){
    if(typeof XLSX==='undefined') return UI.toast('Biblioteca de planilhas indisponível. Recarregue a página.','error',6000);
    const cycle=this.cycle;
    const evs=Reviews.evaluations().filter(e=>e.cycle===cycle);
    const titles=[...new Set(evs.flatMap(e=>(e.criteria||[]).map(c=>c.title)))];
    const label=v=>{ const n=Number(v); return n===0?'N/A':Number.isFinite(n)?n:''; };
    const rows=evs.map(e=>{
      const self=Reviews.selfFor(e.crew_id,e.cycle);
      const row={Ciclo:Reviews.cycleLabel(e.cycle),Data:U.date(e.review_date),Colaborador:e.crew_name,'Matrícula':e.crew_registration,'Função':e.crew_role,
        Obra:e.project_label,Avaliador:e.evaluator_name,Status:(Reviews.STATUS[e.status]||[e.status])[0],
        'Nota líder':Reviews.num(e.score),Comportamentais:Reviews.num(e.behavioral_score),Operacionais:Reviews.num(e.operational_score),
        'Nota autoavaliação':self?Reviews.num(self.score):null,'Nota 360º':Reviews.score360(e.score,self?self.score:null),
        Faixa:(Reviews.band(Reviews.framingScore(e))||{}).label||'','Recomendação':e.recommendation,
        'Pontos fortes':e.strengths,'A desenvolver':e.improvements,'Plano de ação':e.action_plan,'Comentário do colaborador':e.employee_comment};
      titles.forEach(t=>{ const c=(e.criteria||[]).find(x=>x.title===t); row[t]=c?label((e.answers||{})[c.id]):''; });
      return row;
    });
    const selfRows=Reviews.selfAnswers().filter(a=>a.cycle===cycle).map(a=>{
      const row={Ciclo:Reviews.cycleLabel(a.cycle),'Enviada em':U.date(a.submitted_at),Colaborador:a.crew_name,Nota:Reviews.num(a.score),
        Comportamentais:Reviews.num(a.behavioral_score),Operacionais:Reviews.num(a.operational_score),
        'Faz de melhor':a.strengths,'Quer melhorar':a.improvements,'Apoio pedido':a.support_needed};
      (a.criteria||[]).forEach(c=>{ row[c.title]=label((a.answers||{})[c.id]); });
      return row;
    });
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{Aviso:'Sem avaliações no ciclo'}]),'Avaliações');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(selfRows.length?selfRows:[{Aviso:'Sem autoavaliações no ciclo'}]),'Autoavaliações');
    XLSX.writeFile(wb,`avaliacoes-${cycle}.xlsx`);
    UI.toast('Avaliações exportadas em Excel','success');
  },

  /* ---------------- Ficha do colaborador ---------------- */
  fichaMarkup(crewId){
    const cycle=this.cycle;
    const crew=Reviews.crewAll().find(x=>x.id===String(crewId))||{};
    const name=Reviews.crewName(crewId);
    const ev=Reviews.evalFor(crewId,cycle);
    const self=Reviews.selfFor(crewId,cycle);
    const prev=Reviews.evalFor(crewId,Reviews.previousCycle(cycle));
    const cur=ev&&Reviews.counted(ev)?Reviews.framingScore(ev):null;
    const pScore=prev&&Reviews.counted(prev)?Reviews.framingScore(prev):null;
    const sug=Reviews.suggestion(cur,pScore);
    const history=Reviews.evaluations().filter(e=>String(e.crew_id)===String(crewId)).sort((a,b)=>String(b.cycle).localeCompare(String(a.cycle)));
    const selfHistory=Reviews.selfAnswers().filter(a=>String(a.crew_id)===String(crewId));
    const criteria=(ev&&ev.criteria)||(self&&self.criteria)||[];
    const fb=[
      ...history.filter(e=>Reviews.counted(e)).map(e=>({date:U.date(e.review_date),by:`Líder: ${e.evaluator_name||'—'}`,good:e.strengths,dev:e.improvements,plan:[e.action_plan,e.employee_comment?`Colaborador: “${e.employee_comment}”`:''].filter(Boolean).join(' · '),at:e.review_date})),
      ...selfHistory.map(a=>({date:U.date(a.submitted_at),by:'Autoavaliação (link)',good:a.strengths,dev:a.improvements,plan:a.support_needed?`Apoio pedido: ${a.support_needed}`:'',at:a.submitted_at}))
    ].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
    return `
      <section class="card rv-profile">
        <span class="avatar-ph large">${U.esc(Reviews.initials(name))}</span>
        <div class="rv-profile-info"><b>${U.esc(name)}</b><small>${crew.registration?`Mat. ${U.esc(crew.registration)} · `:''}${U.esc(crew.internalRole||(ev&&ev.crew_role)||'Sem função')}</small>${ev?`<small>Líder: ${U.esc(ev.evaluator_name||'—')}${ev.project_label?` · ${U.esc(ev.project_label)}`:''}</small>`:''}</div>
        <div class="rv-profile-tiles">
          <span><small>Nota líder</small><b>${Reviews.fmt(ev?ev.score:null)}</b></span>
          <span><small>Autoavaliação</small><b>${Reviews.fmt(self?self.score:null)}</b></span>
          <span class="hl"><small>Nota 360º</small><b>${Reviews.fmt(ev?Reviews.score360(ev.score,self?self.score:null):null)}</b></span>
          <span><small>Enquadramento</small><span class="tag ${sug.tag}">${U.esc(sug.label)}</span></span>
        </div>
      </section>
      <div class="rv-grid-2">
        <section class="card rv-card">
          <div class="rv-card-head"><h3>Líder × autoavaliação · ${U.esc(Reviews.cycleShort(cycle))}</h3><span class="rv-legend"><span><i style="background:var(--blue)"></i>Líder</span><span><i style="background:#b8bcc6"></i>Autoavaliação</span></span></div>
          ${criteria.map(c=>{
            const l=Number(ev&&(ev.answers||{})[c.id]);
            const sc=self?(self.criteria||[]).find(x=>x.id===c.id||U.norm(x.title)===U.norm(c.title)):null;
            const a=Number(sc&&(self.answers||{})[sc.id]);
            const lv=l>=1&&l<=4?l:null, av=a>=1&&a<=4?a:null;
            const d=lv!=null&&av!=null?av-lv:null;
            return `<div class="rv-pair"><span title="${U.esc(c.title)}">${U.esc(c.title)}</span><span class="rv-pair-bars"><i class="rv-bar"><i style="width:${lv?lv/4*100:0}%;background:var(--blue)"></i></i><i class="rv-bar"><i style="width:${av?av/4*100:0}%;background:#b8bcc6"></i></i></span><small class="${d?'rv-warn-text':''}">${lv==null?'N/A':lv} · ${av==null?(self?'N/A':'—'):av}</small></div>`;
          }).join('')||'<div class="empty">Sem avaliação neste ciclo.</div>'}
        </section>
        <section class="card rv-card"><h3>Histórico de avaliações</h3>
          ${history.map(e=>`<button type="button" class="rv-hist" data-rv-open="${U.esc(e.id)}"><b>${U.esc(Reviews.cycleLabel(e.cycle))}</b><b class="num">${Reviews.fmt(e.score)}</b><small>${U.esc(U.date(e.review_date))} · ${U.esc(e.evaluator_name||'—')}</small>${Reviews.statusTag(e.status)}</button>`).join('')||'<div class="empty">Nenhuma avaliação registrada.</div>'}
        </section>
      </div>
      <section class="card rv-card"><h3>Feedbacks</h3>
        ${fb.map(f=>`<article class="rv-fb-line"><span><b>${U.esc(f.date)}</b><small>${U.esc(f.by)}</small></span><span><b class="rv-good-text">Pontos fortes</b>${U.esc(f.good||'—')}</span><span><b class="rv-warn-text">A desenvolver</b>${U.esc(f.dev||'—')}</span><span><b>Plano e comentários</b>${U.esc(f.plan||'—')}</span></article>`).join('')||'<div class="empty">Nenhum feedback registrado.</div>'}
      </section>`;
  },

  /* ---------------- Detalhe ---------------- */
  detail(id){
    const e=Reviews.evaluations().find(x=>String(x.id)===String(id));
    if(!e) return UI.toast('Avaliação não encontrada.','warn');
    const self=Reviews.selfFor(e.crew_id,e.cycle);
    const me=typeof Cloud!=='undefined'&&Cloud.user()?Cloud.user().id:'';
    const isAdmin=Reviews.isAdmin();
    const mine=e.evaluator_id===me;
    const editable=['draft','returned'].includes(e.status)&&(isAdmin||mine);
    const groups=Reviews.GROUPS.map(([key,label])=>{
      const items=(e.criteria||[]).filter(c=>c.group===key);
      if(!items.length) return '';
      return `<h4 class="rv-detail-group">${label}</h4>${items.map(c=>{
        const v=(e.answers||{})[c.id];
        const sc=self?(self.criteria||[]).find(x=>x.id===c.id||U.norm(x.title)===U.norm(c.title)):null;
        const sv=sc?(self.answers||{})[sc.id]:undefined;
        const txt=n=>n===undefined||n===null?'—':Number(n)===0?'N/A':`${n} · ${(Reviews.SCALE.find(s=>s[0]===Number(n))||[])[1]||''}`;
        return `<div class="rv-detail-row"><span>${U.esc(c.title)}</span><b>${U.esc(txt(v))}</b><small>Auto: ${U.esc(txt(sv))}</small></div>`;
      }).join('')}`;
    }).join('');
    const actions=[];
    if(isAdmin&&e.status==='submitted'){
      actions.push(`<button class="btn btn-ghost" onclick="Views.avaliacoes.decide(${U.jsArg(e.id)},'return')"><i data-lucide="undo-2"></i>Devolver</button>`);
      actions.push(`<button class="btn btn-primary" onclick="Views.avaliacoes.decide(${U.jsArg(e.id)},'validate')"><i data-lucide="check"></i>Validar</button>`);
    }
    if(isAdmin&&e.status==='validated') actions.push(`<button class="btn btn-ghost" onclick="Views.avaliacoes.decide(${U.jsArg(e.id)},'reopen')"><i data-lucide="unlock"></i>Reabrir</button>`);
    if(editable){
      actions.push(`<button class="btn btn-danger" onclick="Views.avaliacoes.removeEvaluation(${U.jsArg(e.id)})"><i data-lucide="trash-2"></i>Excluir</button>`);
      actions.push(`<button class="btn btn-primary" onclick="UI.close();Views.avaliacoes.form(${U.jsArg(e.id)})"><i data-lucide="pencil"></i>Editar</button>`);
    }
    UI.modal({title:`Avaliação · ${e.crew_name||'Colaborador'}`,wide:true,body:`
      <div class="rv-detail-head">
        <div><b>${U.esc(e.crew_name)}</b><small>${U.esc(e.crew_role||'Sem função')} · ${U.esc(Reviews.cycleLabel(e.cycle))} · ${U.esc(U.date(e.review_date))}</small><small>Líder: ${U.esc(e.evaluator_name||'—')}${e.project_label?` · ${U.esc(e.project_label)}`:''}</small></div>
        <div class="rv-detail-score"><b>${Reviews.fmt(e.score)}</b><small>de 4 · ${Reviews.pct(e.score)}</small>${Reviews.bandTag(e.score)}</div>
      </div>
      <div class="rv-detail-tags">${Reviews.statusTag(e.status)}<span class="tag tag-gray">Comportamentais ${Reviews.fmt(e.behavioral_score)}</span><span class="tag tag-gray">Operacionais ${Reviews.fmt(e.operational_score)}</span>${self?`<span class="tag tag-blue">Autoavaliação ${Reviews.fmt(self.score)}</span><span class="tag tag-blue">360º ${Reviews.fmt(Reviews.score360(e.score,self.score))}</span>`:''}</div>
      ${e.status==='returned'&&e.return_reason?`<div class="rv-note warn"><i data-lucide="undo-2"></i><span><b>Motivo da devolução:</b> ${U.esc(e.return_reason)}</span></div>`:''}
      ${groups}
      <h4 class="rv-detail-group">Feedback</h4>
      <div class="rv-detail-text"><b>Pontos fortes</b><p>${U.esc(e.strengths||'—')}</p><b>Pontos a desenvolver</b><p>${U.esc(e.improvements||'—')}</p><b>Plano de ação</b><p>${U.esc(e.action_plan||'—')}</p>
        <b>Recomendação do líder</b><p>${U.esc(e.recommendation||'—')}</p>
        <b>Conversa com o colaborador</b><p>${e.employee_acknowledged?`Feedback conversado${e.feedback_date?` em ${U.esc(U.date(e.feedback_date))}`:''}.`:'Ainda não registrado.'}${e.employee_comment?` Comentário: “${U.esc(e.employee_comment)}”`:''}</p></div>`,
      footer:`<button class="btn btn-ghost" onclick="UI.close();Views.avaliacoes.openFicha(${U.jsArg(e.crew_id)})"><i data-lucide="line-chart"></i>Ficha</button><span style="flex:1"></span>${actions.join('')||'<button class="btn btn-primary" onclick="UI.close()">Fechar</button>'}`});
  },
  selfDetail(crewId,cycle){
    const a=Reviews.selfFor(crewId,cycle);
    if(!a) return UI.toast('Autoavaliação não encontrada.','warn');
    UI.modal({title:`Autoavaliação · ${a.crew_name||'Colaborador'}`,wide:true,body:`
      <div class="rv-detail-head"><div><b>${U.esc(a.crew_name)}</b><small>${U.esc(Reviews.cycleLabel(a.cycle))} · enviada em ${U.esc(U.date(a.submitted_at))}</small></div>
        <div class="rv-detail-score"><b>${Reviews.fmt(a.score)}</b><small>de 4 · ${Reviews.pct(a.score)}</small></div></div>
      ${(a.criteria||[]).map(c=>{ const v=(a.answers||{})[c.id]; return `<div class="rv-detail-row"><span>${U.esc(c.title)}</span><b>${Number(v)===0?'N/A':U.esc(String(v??'—'))}</b><small></small></div>`; }).join('')}
      <div class="rv-detail-text"><b>O que faz de melhor</b><p>${U.esc(a.strengths||'—')}</p><b>Onde quer melhorar</b><p>${U.esc(a.improvements||'—')}</p><b>Apoio que precisa</b><p>${U.esc(a.support_needed||'—')}</p></div>
      <p class="rv-muted">Resposta enviada pelo colaborador pelo link. Não pode ser alterada.</p>`,
      footer:'<button class="btn btn-primary" onclick="UI.close()">Fechar</button>'});
  },
  decide(id,decision){
    const run=async reason=>{
      UI.loading(true,'Salvando…');
      try{
        await Cloud.reviewRpc('clique_obras_review_decide',{target_id:id,decision,reason:reason||''});
        await Reviews.loadData(true);
        UI.loading(false); UI.closeAll();
        UI.toast(decision==='validate'?'Avaliação validada.':decision==='return'?'Avaliação devolvida ao líder.':'Avaliação reaberta.','success');
        App.render();
      }catch(err){ UI.loading(false); UI.toast('Não foi possível concluir: '+Reviews.errorText(err),'error',7000); }
    };
    if(decision==='validate') return run('');
    UI.modal({title:decision==='return'?'Devolver avaliação':'Reabrir avaliação',body:`
      <label>Motivo *<textarea id="rv-reason" rows="3" placeholder="O que o líder precisa ajustar"></textarea></label>`,
      footer:`<button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-primary" id="rv-reason-ok">${decision==='return'?'Devolver':'Reabrir'}</button>`,
      onOpen:()=>{ document.getElementById('rv-reason-ok').onclick=()=>{
        const reason=document.getElementById('rv-reason').value.trim();
        if(!reason) return UI.toast('Informe o motivo.','warn');
        run(reason);
      }; }});
  },
  removeEvaluation(id){
    UI.confirm('Excluir esta avaliação? Esta ação não pode ser desfeita.',async()=>{
      UI.loading(true,'Excluindo…');
      try{
        await Cloud.reviewRpc('clique_obras_review_delete',{target_id:id});
        await Reviews.loadData(true);
        UI.loading(false); UI.toast('Avaliação excluída.','success'); App.render();
      }catch(err){ UI.loading(false); UI.toast('Não foi possível excluir: '+Reviews.errorText(err),'error',7000); }
    });
  },

  /* ---------------- Formulário do líder ---------------- */
  form(id='',crewId=''){
    const e=id?Reviews.evaluations().find(x=>String(x.id)===String(id)):null;
    if(id&&!e) return UI.toast('Avaliação não encontrada.','warn');
    if(e&&!['draft','returned'].includes(e.status)) return this.detail(e.id);
    const crew=Reviews.crewList();
    if(!e&&!crew.length) return UI.toast(Reviews.isAdmin()?'Nenhum colaborador ativo cadastrado.':'Nenhum colaborador na sua equipe de avaliação. Fale com o administrador.','warn',6000);
    const start=e?String(e.crew_id):String(crewId||'');
    const pick=crew.find(x=>x.id===start);
    const form=e?null:Reviews.formFor(pick?pick.internalRole:'');
    if(!e&&!form) return UI.toast('Nenhum formulário de avaliação ativo. Peça ao administrador para criar um.','warn',6000);
    this.draft={
      id:e?e.id:'',crewId:start,step:e||pick?2:1,
      formId:e?e.form_id:form.id,criteria:e?(e.criteria||[]):(form.criteria||[]),
      reviewDate:e?e.review_date:Reviews.today(),projectId:e?(e.project_id||''):'',projectLabel:e?e.project_label:'',
      answers:{...(e?e.answers:{})},strengths:e?e.strengths:'',improvements:e?e.improvements:'',actionPlan:e?e.action_plan:'',
      recommendation:e?e.recommendation:'',feedbackDate:e?(e.feedback_date||''):'',acknowledged:e?!!e.employee_acknowledged:false,
      employeeComment:e?e.employee_comment:'',returnReason:e&&e.status==='returned'?e.return_reason:''
    };
    UI.modal({title:e?'Editar avaliação':'Nova avaliação de desempenho',wide:true,
      body:'<div id="rv-form"></div>',footer:'<div id="rv-form-foot" class="rv-form-foot"></div>',
      onOpen:m=>{ m.classList.add('review-composer-modal'); this.paintForm(); }});
  },
  formSteps(){
    const d=this.draft;
    const has=g=>(d.criteria||[]).some(c=>c.group===g);
    return [[1,'Identificação','Quem e quando'],...(has('comportamental')?[[2,'Comportamentais',`${d.criteria.filter(c=>c.group==='comportamental').length} itens`]]:[]),
      ...(has('operacional')?[[3,'Operacionais',`${d.criteria.filter(c=>c.group==='operacional').length} itens`]]:[]),[4,'Feedback','Conversa e envio']];
  },
  collectForm(){
    const d=this.draft; if(!d) return;
    const val=id=>{ const el=document.getElementById(id); return el?el.value:undefined; };
    if(val('rv-f-crew')!==undefined&&!d.id){
      const crewId=val('rv-f-crew');
      if(crewId!==d.crewId){
        d.crewId=crewId;
        const pick=Reviews.crewList().find(x=>x.id===crewId);
        const form=Reviews.formFor(pick?pick.internalRole:'');
        if(form&&form.id!==d.formId){ d.formId=form.id; d.criteria=form.criteria||[]; d.answers={}; }
      }
    }
    if(val('rv-f-form')!==undefined&&!d.id&&val('rv-f-form')!==d.formId){
      const form=Reviews.forms().find(f=>f.id===val('rv-f-form'));
      if(form){ d.formId=form.id; d.criteria=form.criteria||[]; d.answers={}; }
    }
    if(val('rv-f-date')!==undefined) d.reviewDate=val('rv-f-date');
    if(val('rv-f-project')!==undefined){
      d.projectId=val('rv-f-project');
      const el=document.getElementById('rv-f-project');
      d.projectLabel=d.projectId&&el&&el.selectedOptions[0]?el.selectedOptions[0].textContent:'';
    }
    ['strengths','improvements','actionPlan','recommendation','feedbackDate','employeeComment'].forEach(key=>{
      const v=val(`rv-f-${key}`); if(v!==undefined) d[key]=v;
    });
    const ack=document.getElementById('rv-f-ack'); if(ack) d.acknowledged=ack.checked;
  },
  summaryMarkup(){
    const d=this.draft;
    const sc=Reviews.scores(d.criteria,d.answers);
    return `<div class="rv-form-summary" id="rv-form-summary">
      <span><small>Nota geral</small><b>${Reviews.fmt(sc.score)}</b></span>
      <span><small>Comportamentais</small><b>${Reviews.fmt(sc.behavioral)}</b></span>
      <span><small>Operacionais</small><b>${Reviews.fmt(sc.operational)}</b></span>
      <span>${Reviews.bandTag(sc.score)}</span>
      <span class="rv-muted">${sc.answered} de ${sc.total} respondidos</span>
    </div>`;
  },
  paintForm(){
    const d=this.draft; const box=document.getElementById('rv-form'); const foot=document.getElementById('rv-form-foot');
    if(!d||!box||!foot) return;
    const steps=this.formSteps();
    if(!steps.some(s=>s[0]===d.step)) d.step=steps[0][0];
    const crew=Reviews.crewAll();
    const pick=crew.find(x=>x.id===d.crewId);
    let content='';
    if(d.step===1){
      const list=Reviews.crewList();
      const projects=typeof RDO!=='undefined'&&typeof RDO.formProjects==='function'?RDO.formProjects(d.projectId):[];
      const forms=Reviews.forms();
      content=`<div class="form-grid rv-form-card">
        <div class="full"><label>Colaborador *</label><select id="rv-f-crew" ${d.id?'disabled':''}><option value="">Selecione…</option>${(d.id&&pick&&!list.some(x=>x.id===pick.id)?[pick,...list]:list).map(x=>`<option value="${U.esc(x.id)}" ${x.id===d.crewId?'selected':''}>${U.esc(x.name)}${x.registration?` · Mat. ${U.esc(x.registration)}`:''}</option>`).join('')}</select></div>
        <div><label>Função</label><input value="${U.esc(pick?pick.internalRole||'Sem função':'—')}" disabled></div>
        <div><label>Avaliador</label><input value="${U.esc((Cloud.user()&&(Cloud.user().user_metadata||{}).full_name)||(Cloud.user()&&Cloud.user().email)||'Você')}" disabled></div>
        <div><label>Data da avaliação *</label><input id="rv-f-date" type="date" value="${U.esc(d.reviewDate)}" max="${Reviews.today()}"></div>
        <div><label>Obra (opcional)</label><select id="rv-f-project"><option value="">Sem obra</option>${projects.map(p=>`<option value="${U.esc(p.id)}" ${String(p.id)===String(d.projectId)?'selected':''}>${U.esc(p.label)}</option>`).join('')}</select></div>
        <div><label>Ciclo</label><input value="${U.esc(Reviews.cycleLabel(Reviews.cycleOf(d.reviewDate)))}" disabled></div>
        <div><label>Formulário</label><select id="rv-f-form" ${d.id?'disabled':''}>${(d.id?[{id:d.formId,name:'Formulário desta avaliação'}]:forms).map(f=>`<option value="${U.esc(f.id)}" ${f.id===d.formId?'selected':''}>${U.esc(f.name)}</option>`).join('')}</select></div>
        <p class="full rv-muted">O formulário é escolhido pela função do colaborador. Depois de criada, a avaliação guarda os itens da época, mesmo que o formulário mude.</p>
      </div>`;
    }else if(d.step===2||d.step===3){
      const group=d.step===2?'comportamental':'operacional';
      const items=d.criteria.filter(c=>c.group===group);
      content=`<div class="rv-scale-note"><b>${d.step===2?'Fatores comportamentais':'Fatores operacionais'}</b><span>Ótimo 4 · Bom 3 · Regular 2 · Baixo 1 · Não se aplica fica fora da média</span></div>
        ${items.map((c,i)=>`<article class="rv-item">
          <div class="rv-item-head"><span class="rv-item-n">${String(d.criteria.indexOf(c)+1).padStart(2,'0')}</span><div><b>${U.esc(c.title)}</b><p>${U.esc(c.description||'')}</p></div></div>
          <div class="rv-scale" role="radiogroup" aria-label="${U.esc(c.title)}">${Reviews.SCALE.map(([v,label])=>{
            const on=Number(d.answers[c.id])===v&&Object.prototype.hasOwnProperty.call(d.answers,c.id);
            return `<button type="button" role="radio" aria-checked="${on}" class="${on?'on':''}" data-rv-answer="${U.esc(c.id)}" data-value="${v}"><b>${v===0?'N/A':v}</b><span>${label}</span></button>`;
          }).join('')}</div>
        </article>`).join('')}`;
    }else{
      content=`<div class="form-grid rv-form-card">
        <div class="full"><label>Pontos fortes *</label><textarea id="rv-f-strengths" rows="3" maxlength="4000">${U.esc(d.strengths)}</textarea></div>
        <div class="full"><label>Pontos a desenvolver *</label><textarea id="rv-f-improvements" rows="3" maxlength="4000">${U.esc(d.improvements)}</textarea></div>
        <div class="full"><label>Plano de ação para o próximo ciclo</label><textarea id="rv-f-actionPlan" rows="2" maxlength="4000" placeholder="Ex.: reciclagem NR-10 até março">${U.esc(d.actionPlan)}</textarea></div>
        <div><label>Recomendação do líder (cargos e salários)</label><select id="rv-f-recommendation"><option value="">Selecione…</option>${Reviews.RECOMMENDATIONS.map(r=>`<option ${r===d.recommendation?'selected':''}>${U.esc(r)}</option>`).join('')}</select></div>
        <div><label>Feedback conversado em</label><input id="rv-f-feedbackDate" type="date" value="${U.esc(d.feedbackDate)}" max="${Reviews.today()}"></div>
        <label class="full check-item rv-ack"><input id="rv-f-ack" type="checkbox" ${d.acknowledged?'checked':''}><span>O colaborador recebeu o feedback e está ciente da avaliação.</span></label>
        <div class="full"><label>Comentário do colaborador (opcional)</label><textarea id="rv-f-employeeComment" rows="2" maxlength="4000">${U.esc(d.employeeComment)}</textarea></div>
      </div>`;
    }
    box.innerHTML=`
      ${d.returnReason?`<div class="rv-note warn"><i data-lucide="undo-2"></i><span><b>Devolvida:</b> ${U.esc(d.returnReason)}</span></div>`:''}
      <nav class="rv-steps" aria-label="Etapas">${steps.map(([n,label,sub])=>`<button type="button" class="${n===d.step?'on':''}" data-rv-step="${n}"><span>${n===d.step?'':''}${steps.findIndex(s=>s[0]===n)+1}</span><b>${label}</b><small>${sub}</small></button>`).join('')}</nav>
      ${pick&&d.step!==1?`<div class="rv-form-who"><span class="avatar-ph">${U.esc(Reviews.initials(pick.name))}</span><span><b>${U.esc(pick.name)}</b><small>${U.esc(pick.internalRole||'Sem função')} · ${U.esc(Reviews.cycleLabel(Reviews.cycleOf(d.reviewDate)))}</small></span></div>`:''}
      ${this.summaryMarkup()}
      <div class="rv-form-content">${content}</div>`;
    const idx=steps.findIndex(s=>s[0]===d.step);
    const last=idx===steps.length-1;
    foot.innerHTML=`<button class="btn btn-ghost" id="rv-f-prev" ${idx===0?'disabled':''}>Voltar</button><span style="flex:1"></span>
      <button class="btn btn-ghost" id="rv-f-save">Salvar rascunho</button>
      ${last?'<button class="btn btn-primary" id="rv-f-submit"><i data-lucide="send"></i>Enviar para validação</button>':'<button class="btn btn-primary" id="rv-f-next">Próxima etapa</button>'}`;
    box.querySelectorAll('[data-rv-step]').forEach(b=>b.onclick=()=>{ this.collectForm(); d.step=Number(b.dataset.rvStep); this.paintForm(); this.scrollFormTop(); });
    box.querySelectorAll('[data-rv-answer]').forEach(b=>b.onclick=()=>{
      d.answers[b.dataset.rvAnswer]=Number(b.dataset.value);
      b.parentElement.querySelectorAll('button').forEach(x=>{ const on=x===b; x.classList.toggle('on',on); x.setAttribute('aria-checked',String(on)); });
      const sum=document.getElementById('rv-form-summary');
      if(sum) sum.outerHTML=this.summaryMarkup();
    });
    const crewSel=document.getElementById('rv-f-crew');
    if(crewSel) crewSel.onchange=()=>{ this.collectForm(); this.paintForm(); };
    const formSel=document.getElementById('rv-f-form');
    if(formSel) formSel.onchange=()=>{ this.collectForm(); this.paintForm(); };
    const dateIn=document.getElementById('rv-f-date');
    if(dateIn) dateIn.onchange=()=>{ this.collectForm(); this.paintForm(); };
    const go=delta=>{ this.collectForm(); const i=steps.findIndex(s=>s[0]===d.step)+delta; if(i>=0&&i<steps.length){ d.step=steps[i][0]; this.paintForm(); this.scrollFormTop(); } };
    document.getElementById('rv-f-prev').onclick=()=>go(-1);
    const next=document.getElementById('rv-f-next');
    if(next) next.onclick=()=>{
      if(d.step===1&&!d.crewId&&!document.getElementById('rv-f-crew').value) return UI.toast('Selecione o colaborador.','warn');
      go(1);
    };
    document.getElementById('rv-f-save').onclick=()=>this.saveForm(false);
    const submit=document.getElementById('rv-f-submit');
    if(submit) submit.onclick=()=>this.saveForm(true);
    U.icons();
  },
  scrollFormTop(){ const body=document.querySelector('#modal .modal-body'); if(body) body.scrollTop=0; },
  async saveForm(submit){
    this.collectForm();
    const d=this.draft;
    if(!d.crewId) return UI.toast('Selecione o colaborador.','warn');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(d.reviewDate||''))) return UI.toast('Informe a data da avaliação.','warn');
    if(submit){
      const sc=Reviews.scores(d.criteria,d.answers);
      if(sc.answered<sc.total){
        const firstMissing=d.criteria.find(c=>!Object.prototype.hasOwnProperty.call(d.answers,c.id));
        d.step=firstMissing&&firstMissing.group==='operacional'?3:2; this.paintForm();
        return UI.toast(`Faltam ${sc.total-sc.answered} item(ns). Use "Não se aplica" quando for o caso.`,'warn',6000);
      }
      if(!String(d.strengths||'').trim()||!String(d.improvements||'').trim()) return UI.toast('Preencha pontos fortes e pontos a desenvolver.','warn');
    }
    UI.loading(true,submit?'Enviando avaliação…':'Salvando rascunho…');
    try{
      const saved=await Cloud.reviewRpc('clique_obras_review_save',{payload:{
        id:d.id||'',crewId:d.crewId,formId:d.formId,reviewDate:d.reviewDate,projectId:d.projectId||'',projectLabel:d.projectLabel||'',
        answers:d.answers,strengths:d.strengths,improvements:d.improvements,actionPlan:d.actionPlan,recommendation:d.recommendation,
        feedbackDate:d.feedbackDate||'',acknowledged:!!d.acknowledged,employeeComment:d.employeeComment,submit:!!submit
      }});
      if(saved&&saved.id) d.id=saved.id;
      await Reviews.loadData(true);
      UI.loading(false);
      if(submit){ UI.closeAll(); this.draft=null; UI.toast('Avaliação enviada para validação.','success'); App.render(); }
      else{ UI.toast('Rascunho salvo.','success'); if(State.view==='avaliacoes') App.render(); }
    }catch(err){ UI.loading(false); UI.toast('Não foi possível salvar: '+Reviews.errorText(err),'error',8000); }
  },

  /* ---------------- Link de autoavaliação ---------------- */
  sendLink(crewId){
    const cycle=Reviews.currentCycle();
    const state=Reviews.linkState(crewId,cycle);
    if(state.key==='answered') return this.selfDetail(crewId,cycle);
    const name=Reviews.crewName(crewId);
    const create=async()=>{
      UI.loading(true,'Gerando link…');
      try{
        const res=await Cloud.reviewRpc('clique_obras_review_create_link',{target_crew_id:String(crewId)});
        await Reviews.loadData(true);
        UI.loading(false);
        App.render();
        this.linkSheet(res,name);
      }catch(err){ UI.loading(false); UI.toast('Não foi possível gerar o link: '+Reviews.errorText(err),'error',8000); }
    };
    if(state.key==='open') return UI.confirm(`Já existe um link aberto para <b>${U.esc(name)}</b>. Gerar um novo cancela o anterior. Continuar?`,create,false);
    create();
  },
  linkSheet(res,name){
    const url=Reviews.linkUrl(res.token);
    const first=String(name||'').trim().split(/\s+/)[0]||'';
    const org=(typeof Cloud!=='undefined'&&Cloud.organization()&&Cloud.organization().name)||'';
    const msg=`Olá${first?`, ${first}`:''}! Esta é a sua autoavaliação de desempenho${org?` na ${org}`:''}. Leva uns 5 minutos e só pode ser enviada uma vez: ${url}`;
    UI.modal({title:'Link de autoavaliação',body:`
      <p>Para <b>${U.esc(name)}</b>. Ele responde pelo celular, sem login.</p>
      <div class="rv-link-box" id="rv-link-url">${U.esc(url)}</div>
      <ul class="rv-link-facts"><li>Válido até ${U.esc(U.date(res.expiresAt))}</li><li>Uso único: depois do envio o link é encerrado</li><li>O colaborador não vê a nota do líder</li><li>Por segurança o link aparece só agora. Para enviar de novo, gere outro (o anterior é cancelado).</li></ul>`,
      footer:`<button class="btn btn-ghost" id="rv-link-revoke" style="color:var(--red)">Cancelar link</button><span style="flex:1"></span>
        <button class="btn btn-ghost" id="rv-link-copy"><i data-lucide="copy"></i>Copiar</button>
        <button class="btn btn-primary" id="rv-link-wa"><i data-lucide="message-circle"></i>WhatsApp</button>`,
      onOpen:()=>{
        document.getElementById('rv-link-copy').onclick=async()=>{
          try{ await navigator.clipboard.writeText(url); UI.toast('Link copiado.','success'); }
          catch(err){ const range=document.createRange(); range.selectNodeContents(document.getElementById('rv-link-url')); const sel=getSelection(); sel.removeAllRanges(); sel.addRange(range); UI.toast('Selecione e copie o link.','info'); }
        };
        document.getElementById('rv-link-wa').onclick=()=>{ window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`,'_blank','noopener'); };
        document.getElementById('rv-link-revoke').onclick=()=>this.revokeLink(res.id);
      }});
  },
  revokeLink(linkId){
    UI.confirm('Cancelar este link? O colaborador não conseguirá mais responder por ele.',async()=>{
      UI.loading(true,'Cancelando link…');
      try{
        await Cloud.reviewRpc('clique_obras_review_revoke_link',{target_link_id:linkId});
        await Reviews.loadData(true);
        UI.loading(false); UI.toast('Link cancelado.','success'); App.render();
      }catch(err){ UI.loading(false); UI.toast('Não foi possível cancelar: '+Reviews.errorText(err),'error',7000); }
    });
  },

  /* ---------------- Configurações (administrador) ---------------- */
  configMarkup(){
    const s=Reviews.settings();
    const toggles=[
      ['enabled','Módulo de avaliação de desempenho','Mostra o menu para os avaliadores. Desligado, nada muda no sistema e os dados ficam guardados.'],
      ['leaders_enabled','Líderes avaliam (inclusive pelo celular)','Usuários habilitados como avaliador entram no sistema e avaliam só a própria equipe. Um Apontador de RDO continua apontando RDO normalmente.'],
      ['self_review_enabled','Autoavaliação por link (360º)','Líder ou administrador gera um link de uso único; o colaborador responde sem login e a resposta entra na nota 360º.']
    ];
    const forms=Reviews.forms();
    return `
      <section class="card rv-card rv-toggles">${toggles.map(([key,title,desc])=>`<label class="rv-toggle"><span><b>${title}</b><small>${desc}</small></span><input type="checkbox" class="rv-switch" data-rv-toggle="${key}" ${s[key]?'checked':''} aria-label="${U.esc(title)}"></label>`).join('')}</section>
      <div class="rv-grid-2">
        <section class="card rv-card"><h3>Link de autoavaliação</h3>
          <label>Validade do link<select id="rv-cfg-days">${[3,7,15,30].map(d=>`<option value="${d}" ${Number(s.link_days)===d?'selected':''}>${d} dias</option>`).join('')}</select></label>
          <p class="rv-muted">Uso único fixo: o link é encerrado no envio e não pode ser reaberto. Um novo link cancela o anterior.</p>
        </section>
        <section class="card rv-card"><h3>Composição da nota 360º</h3>
          <div class="form-grid"><div><label>Peso do líder (%)</label><input id="rv-cfg-weight" type="number" min="0" max="100" step="5" value="${Reviews.weight()}"></div>
          <div><label>Peso da autoavaliação (%)</label><input value="${100-Reviews.weight()}" disabled></div></div>
          <label>Nota usada no enquadramento de cargos e salários<select id="rv-cfg-framing"><option value="leader" ${s.framing_source!=='360'?'selected':''}>Somente a nota do líder</option><option value="360" ${s.framing_source==='360'?'selected':''}>Nota 360º</option></select></label>
          <div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn btn-primary" id="rv-cfg-save"><i data-lucide="check"></i>Salvar</button></div>
        </section>
      </div>
      <section class="card rv-card">
        <div class="rv-card-head"><h3>Avaliadores (líderes)</h3><span class="rv-muted">Veem só o menu Avaliações e só os colaboradores da equipe deles.</span></div>
        <div id="rv-reviewers"><div class="empty">Carregando usuários…</div></div>
      </section>
      <section class="card rv-card">
        <div class="rv-card-head"><h3>Formulários</h3><button class="btn btn-ghost btn-sm" onclick="Views.avaliacoes.formEditor()"><i data-lucide="plus"></i>Novo formulário</button></div>
        <div class="table-wrap"><div class="table-scroll"><table>
          <thead><tr><th>Nome</th><th>Funções</th><th class="num">Itens</th><th></th></tr></thead>
          <tbody>${forms.map(f=>`<tr><td><b>${U.esc(f.name)}</b> ${f.is_default?'<span class="tag tag-blue">Padrão</span>':''}</td><td>${f.is_default?'Todas as funções sem formulário próprio':U.esc((f.roles||[]).join(', ')||'—')}</td><td class="num">${(f.criteria||[]).length}</td><td style="text-align:right"><button class="btn btn-ghost btn-sm" onclick="Views.avaliacoes.formEditor(${U.jsArg(f.id)})"><i data-lucide="pencil"></i>Editar</button></td></tr>`).join('')}</tbody>
        </table></div></div>
        <p class="rv-muted">Avaliações já feitas guardam os itens da época: mudar um formulário não altera notas antigas.</p>
      </section>`;
  },
  async saveToggle(key,value){
    UI.loading(true,'Salvando…');
    try{
      await Cloud.reviewRpc('clique_obras_review_save_settings',{payload:{[key]:!!value}});
      await Reviews.loadContext();
      UI.loading(false);
      if(typeof App!=='undefined') App.applyNavigationPermissions();
      UI.toast('Configuração salva.','success');
      this.render();
    }catch(err){ UI.loading(false); UI.toast('Não foi possível salvar: '+Reviews.errorText(err),'error',7000); this.render(); }
  },
  async saveSettings(){
    const weight=Number(document.getElementById('rv-cfg-weight').value);
    if(!Number.isFinite(weight)||weight<0||weight>100) return UI.toast('O peso do líder deve ficar entre 0 e 100.','warn');
    UI.loading(true,'Salvando…');
    try{
      await Cloud.reviewRpc('clique_obras_review_save_settings',{payload:{
        link_days:Number(document.getElementById('rv-cfg-days').value),
        leader_weight:Math.round(weight),
        framing_source:document.getElementById('rv-cfg-framing').value
      }});
      await Reviews.loadContext();
      UI.loading(false); UI.toast('Configuração salva.','success'); this.render();
    }catch(err){ UI.loading(false); UI.toast('Não foi possível salvar: '+Reviews.errorText(err),'error',7000); }
  },
  async loadReviewers(){
    const box=document.getElementById('rv-reviewers');
    if(!box) return;
    try{
      const team=await Cloud.listTeam();
      this.teamMembers=team.members||[];
      const reviewers=(Reviews.data&&Reviews.data.reviewers)||[];
      const byUser=Object.fromEntries(reviewers.map(r=>[r.user_id,r]));
      const roleLabel=m=>m.role==='owner'?'Proprietário':m.role==='admin'?'Administrador':typeof Views.configuracoes!=='undefined'&&typeof Views.configuracoes.profileLabel==='function'
        ?Views.configuracoes.profileLabel(m.role,m.permissions,{owner:'Proprietário',admin:'Administrador',editor:'Editor',viewer:'Leitor'}):m.role;
      const rows=this.teamMembers.filter(m=>!['owner','admin'].includes(m.role)).map(m=>{
        const r=byUser[m.user_id];
        const name=(m.profile&&(m.profile.full_name||m.profile.email))||'Usuário';
        const status=r?r.active?['Habilitado','tag-green']:['Desabilitado','tag-gray']:['Não é avaliador','tag-gray'];
        return `<tr><td><b>${U.esc(name)}</b><br><small class="rv-muted">${U.esc(m.profile&&m.profile.email||'')}</small></td><td>${U.esc(roleLabel(m))}</td><td>${r?`${(r.crew_ids||[]).length} colaborador(es)`:'—'}</td><td><span class="tag ${status[1]}">${status[0]}</span></td>
          <td style="text-align:right"><button class="btn btn-ghost btn-sm" onclick="Views.avaliacoes.reviewerForm(${U.jsArg(m.user_id)})"><i data-lucide="users"></i>${r?'Editar equipe':'Habilitar'}</button></td></tr>`;
      });
      box.innerHTML=`<div class="table-wrap"><div class="table-scroll"><table><thead><tr><th>Usuário</th><th>Perfil atual</th><th>Equipe avaliada</th><th>Situação</th><th></th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="5"><div class="empty">Nenhum usuário além de proprietários e administradores. Convide os líderes em Configurações › Usuários.</div></td></tr>'}</tbody></table></div></div>
        <p class="rv-muted">Proprietários e administradores já avaliam qualquer colaborador. Habilitar como avaliador não muda as outras permissões do usuário.</p>`;
      U.icons();
    }catch(err){ box.innerHTML=`<div class="empty">Não foi possível listar os usuários: ${Reviews.errorText(err)}</div>`; }
  },
  reviewerForm(userId){
    const m=(this.teamMembers||[]).find(x=>x.user_id===userId);
    if(!m) return;
    const reviewers=(Reviews.data&&Reviews.data.reviewers)||[];
    const r=reviewers.find(x=>x.user_id===userId);
    const selected=new Set((r&&r.crew_ids)||[]);
    const crew=Reviews.crewList();
    const name=(m.profile&&(m.profile.full_name||m.profile.email))||'Usuário';
    UI.modal({title:`Avaliador · ${name}`,wide:true,body:`
      <label class="check-item rv-ack"><input id="rv-rev-active" type="checkbox" ${!r||r.active?'checked':''}><span><b>Habilitado como avaliador</b><small>Desmarque para tirar o acesso sem perder a equipe definida.</small></span></label>
      <div class="rv-rev-tools"><div class="rdo-search"><i data-lucide="search"></i><input id="rv-rev-search" type="search" placeholder="Buscar colaborador ou função"></div>
        <button class="btn btn-ghost btn-sm" type="button" id="rv-rev-all">Marcar visíveis</button><button class="btn btn-ghost btn-sm" type="button" id="rv-rev-none">Desmarcar visíveis</button><span class="rv-muted" id="rv-rev-count"></span></div>
      <div class="check-list rv-rev-list">${crew.map(x=>`<label class="check-item" data-rv-rev-row="${U.esc(U.norm(`${x.name} ${x.registration} ${x.internalRole}`))}"><input type="checkbox" class="rv-rev-crew" value="${U.esc(x.id)}" ${selected.has(x.id)?'checked':''}><span><b>${U.esc(x.name)}</b><small>${U.esc(x.internalRole||'Sem função')}${x.registration?` · Mat. ${U.esc(x.registration)}`:''}</small></span></label>`).join('')||'<div class="empty">Nenhum colaborador ativo.</div>'}</div>`,
      footer:'<button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-primary" id="rv-rev-save"><i data-lucide="check"></i>Salvar</button>',
      onOpen:()=>{
        const count=()=>{ document.getElementById('rv-rev-count').textContent=`${document.querySelectorAll('.rv-rev-crew:checked').length} selecionado(s)`; };
        const visible=()=>[...document.querySelectorAll('[data-rv-rev-row]')].filter(row=>!row.hidden).map(row=>row.querySelector('input'));
        document.getElementById('rv-rev-search').oninput=e=>{ const q=U.norm(e.target.value); document.querySelectorAll('[data-rv-rev-row]').forEach(row=>{ row.hidden=!!q&&!row.dataset.rvRevRow.includes(q); }); };
        document.getElementById('rv-rev-all').onclick=()=>{ visible().forEach(i=>i.checked=true); count(); };
        document.getElementById('rv-rev-none').onclick=()=>{ visible().forEach(i=>i.checked=false); count(); };
        document.querySelectorAll('.rv-rev-crew').forEach(i=>i.onchange=count);
        count();
        document.getElementById('rv-rev-save').onclick=async()=>{
          const ids=[...document.querySelectorAll('.rv-rev-crew:checked')].map(i=>i.value);
          const active=document.getElementById('rv-rev-active').checked;
          UI.loading(true,'Salvando avaliador…');
          try{
            await Cloud.reviewRpc('clique_obras_review_save_reviewer',{target_user_id:userId,target_crew_ids:ids,target_active:active});
            await Reviews.loadData(true);
            UI.loading(false); UI.closeAll(); UI.toast('Avaliador salvo.','success'); this.render();
          }catch(err){ UI.loading(false); UI.toast('Não foi possível salvar: '+Reviews.errorText(err),'error',7000); }
        };
      }});
  },
  formEditor(formId=''){
    const f=formId?Reviews.forms().find(x=>x.id===formId):null;
    const roles=typeof RDO!=='undefined'&&typeof RDO.crewRoles==='function'?[...new Set(RDO.crewRoles().filter(r=>r.active!==false).map(r=>String(r.name||'').trim()).filter(Boolean))]:[];
    const crewRoles=[...new Set(Reviews.crewList().map(x=>String(x.internalRole||'').trim()).filter(Boolean))];
    const allRoles=[...new Set([...roles,...crewRoles,...((f&&f.roles)||[])])].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    this.editorItems=JSON.parse(JSON.stringify(f?f.criteria:(Reviews.forms().find(x=>x.is_default)||{criteria:[]}).criteria||[]));
    const chosen=new Set((f&&f.roles)||[]);
    UI.modal({title:f?'Editar formulário':'Novo formulário',wide:true,body:`
      <div class="form-grid"><div class="full"><label>Nome *</label><input id="rv-ed-name" maxlength="120" value="${U.esc(f?f.name:'')}" placeholder="Ex.: Avaliação · Eletricistas"></div></div>
      ${f&&f.is_default?'<p class="rv-muted">Formulário padrão: vale para todas as funções que não têm formulário próprio.</p>':`
      <label style="margin-top:12px">Funções que usam este formulário</label>
      <div class="check-list rv-roles">${allRoles.map(r=>`<label class="check-item"><input type="checkbox" class="rv-ed-role" value="${U.esc(r)}" ${chosen.has(r)?'checked':''}><span>${U.esc(r)}</span></label>`).join('')||'<small class="rv-muted">Cadastre funções em Colaboradores › Funções.</small>'}</div>
      <label class="check-item rv-ack"><input id="rv-ed-default" type="checkbox"><span>Tornar este o formulário padrão</span></label>`}
      <div class="rv-card-head" style="margin-top:14px"><h3>Itens</h3><button class="btn btn-ghost btn-sm" type="button" id="rv-ed-add"><i data-lucide="plus"></i>Adicionar item</button></div>
      <div id="rv-ed-items"></div>`,
      footer:`${f&&!f.is_default?'<button class="btn btn-ghost" id="rv-ed-off" style="color:var(--red)">Desativar</button>':''}<span style="flex:1"></span><button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-primary" id="rv-ed-save"><i data-lucide="check"></i>Salvar formulário</button>`,
      onOpen:m=>{
        m.classList.add('review-composer-modal');
        this.paintEditorItems();
        document.getElementById('rv-ed-add').onclick=()=>{ this.readEditorItems(); this.editorItems.push({id:'c'+Math.random().toString(36).slice(2,9),group:'comportamental',title:'',description:'',selfDescription:''}); this.paintEditorItems(); };
        document.getElementById('rv-ed-save').onclick=()=>this.saveFormEditor(f,true);
        const off=document.getElementById('rv-ed-off');
        if(off) off.onclick=()=>UI.confirm('Desativar este formulário? Avaliações já feitas continuam guardadas.',()=>this.saveFormEditor(f,false));
      }});
  },
  readEditorItems(){
    document.querySelectorAll('[data-rv-ed-item]').forEach(row=>{
      const item=this.editorItems[Number(row.dataset.rvEdItem)]; if(!item) return;
      item.title=row.querySelector('[data-k="title"]').value.trim();
      item.group=row.querySelector('[data-k="group"]').value;
      item.description=row.querySelector('[data-k="description"]').value.trim();
      item.selfDescription=row.querySelector('[data-k="selfDescription"]').value.trim();
    });
  },
  paintEditorItems(){
    const box=document.getElementById('rv-ed-items'); if(!box) return;
    box.innerHTML=this.editorItems.map((c,i)=>`<div class="rv-ed-item" data-rv-ed-item="${i}">
      <div class="rv-ed-row"><span class="rv-item-n">${String(i+1).padStart(2,'0')}</span><input data-k="title" maxlength="160" value="${U.esc(c.title)}" placeholder="Título do item" aria-label="Título do item ${i+1}">
        <select data-k="group" aria-label="Grupo do item ${i+1}"><option value="comportamental" ${c.group==='comportamental'?'selected':''}>Comportamental</option><option value="operacional" ${c.group==='operacional'?'selected':''}>Operacional</option></select>
        <button type="button" class="icon-btn" data-rv-ed-move="${i}" data-dir="-1" aria-label="Subir item" ${i===0?'disabled':''}><i data-lucide="arrow-up"></i></button>
        <button type="button" class="icon-btn" data-rv-ed-move="${i}" data-dir="1" aria-label="Descer item" ${i===this.editorItems.length-1?'disabled':''}><i data-lucide="arrow-down"></i></button>
        <button type="button" class="icon-btn" data-rv-ed-del="${i}" aria-label="Remover item"><i data-lucide="trash-2"></i></button></div>
      <textarea data-k="description" rows="2" maxlength="1200" placeholder="O que o líder observa (descrição do papel)">${U.esc(c.description||'')}</textarea>
      <textarea data-k="selfDescription" rows="2" maxlength="1200" placeholder="Como o colaborador lê na autoavaliação (em primeira pessoa)">${U.esc(c.selfDescription||'')}</textarea>
    </div>`).join('')||'<div class="empty">Nenhum item. Adicione pelo menos um.</div>';
    box.querySelectorAll('[data-rv-ed-move]').forEach(b=>b.onclick=()=>{
      this.readEditorItems(); const i=Number(b.dataset.rvEdMove), j=i+Number(b.dataset.dir);
      if(j<0||j>=this.editorItems.length) return;
      [this.editorItems[i],this.editorItems[j]]=[this.editorItems[j],this.editorItems[i]]; this.paintEditorItems();
    });
    box.querySelectorAll('[data-rv-ed-del]').forEach(b=>b.onclick=()=>{ this.readEditorItems(); this.editorItems.splice(Number(b.dataset.rvEdDel),1); this.paintEditorItems(); });
    U.icons();
  },
  async saveFormEditor(f,active){
    if(active!==false) this.readEditorItems();
    const name=(document.getElementById('rv-ed-name')||{}).value||(f?f.name:'');
    if(active!==false){
      if(!String(name).trim()) return UI.toast('Informe o nome do formulário.','warn');
      if(!this.editorItems.length) return UI.toast('Adicione pelo menos um item.','warn');
      if(this.editorItems.some(c=>!c.title)) return UI.toast('Todo item precisa de título.','warn');
    }
    const roles=[...document.querySelectorAll('.rv-ed-role:checked')].map(i=>i.value);
    const def=document.getElementById('rv-ed-default');
    UI.loading(true,'Salvando formulário…');
    try{
      await Cloud.reviewRpc('clique_obras_review_save_form',{payload:{
        id:f?f.id:'',name:String(name).trim(),roles:f&&f.is_default?[]:roles,
        criteria:(active===false?f.criteria:this.editorItems).map(c=>({id:c.id,group:c.group,title:c.title,description:c.description||'',selfDescription:c.selfDescription||''})),
        is_default:!!(def&&def.checked),active:active!==false
      }});
      await Reviews.loadContext();
      UI.loading(false); UI.closeAll(); UI.toast(active===false?'Formulário desativado.':'Formulário salvo.','success'); this.render();
    }catch(err){ UI.loading(false); UI.toast('Não foi possível salvar: '+Reviews.errorText(err),'error',8000); }
  }
};
