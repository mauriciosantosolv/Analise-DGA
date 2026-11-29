/**
 * Aplicação (app.js)
 *
 * Responsabilidades:
 * - App: navegação (go/render), busca global, drag&drop, tema, marca
 * - tratamento global de erros e recuperação
 * - bootstrap: App.init() no DOMContentLoaded
 *
 * Dependências:
 * - todos os módulos (carregar por último)
 *
 * Não modificar:
 * - ordem dos <script> no index.html
 */

/* ================= [9] APLICAÇÃO — roteador, pesquisa global, init ================= */
const App = {
  historyReady:false,
  lastCloudRefresh:0,
  realtimeSyncTimer:null,
  accessCheckTimer:null,
  // v4.2.5 - estado do agrupamento de mudancas vindas da nuvem
  accessCheckFailures:0,
  syncInFlight:null,
  syncQueued:false,
  realtimeChangedStores:new Set(),
  realtimeBurstStart:0,
  realtimeDirty:false,
  viewStores:{
    dashboard:['projects','budgets','purchases','planning','measurements','settings'],
    projetos:['projects'], orcamentos:['budgets'], financeiro:['purchases'],
    planejamento:['planning','planning_history'], rdos:['rdos','workforce_status'], medicoes:['measurements'],
    // v4.5.0 - Planejamento de Colaboradores. A permissao vem de 'crew'
    // (mapeada em Cloud.canViewStore/canEditStore e nas funcoes do Supabase),
    // entao quem ja enxerga a equipe enxerga o planejamento dela.
    planejamentoequipe:['crew_allocations'],
    colaboradores:['crew'], valoreshh:['labor_rates','rdo_financial'], clientes:['clients'],
    categorias:['categories'], basecalculo:['settings'],
    relatorios:['projects','budgets','purchases','planning','measurements','rdos','crew','workforce_status']
  },
  primaryStore(view=State.view){
    return ({projetos:'projects',orcamentos:'budgets',financeiro:'purchases',
      planejamento:'planning',rdos:'rdos',medicoes:'measurements',
      colaboradores:'crew',valoreshh:'labor_rates',clientes:'clients',
      categorias:'categories',basecalculo:'settings',
      planejamentoequipe:'crew_allocations'})[view] || '';
  },
  canOpenView(view){
    if(view==='configuracoes') return true;
    // v4.6.0 - Avaliacao de desempenho: so com a nuvem, com o SQL aplicado e
    // para administrador ou avaliador habilitado (decidido no banco). Vale
    // inclusive para o Apontador de RDO, sem mudar o perfil dele.
    if(view==='avaliacoes') return typeof Reviews!=='undefined' && Reviews.canOpen();
    if(typeof Cloud==='undefined' || !Cloud.active()) return true;
    // v4.2.4 — o Apontador de RDO enxerga apenas o menu Diários de Obra. Ele
    // precisa de leitura em 'crew' para montar a equipe do diário, mas isso
    // não deve abrir o módulo de Colaboradores para ele.
    if(typeof Cloud.isRdoOnly==='function' && Cloud.isRdoOnly())
      return view==='rdos';
    const stores=this.viewStores[view]||[];
    return !stores.length || stores.some(store=>Cloud.canViewStore(store));
  },
  firstAllowedView(){
    return ['dashboard','projetos','rdos','medicoes','colaboradores','orcamentos','financeiro','planejamento','planejamentoequipe','clientes','categorias','basecalculo','relatorios','avaliacoes','configuracoes']
      .find(view=>this.canOpenView(view)) || 'configuracoes';
  },
  applyNavigationPermissions(){
    document.querySelectorAll('.nav-item[data-view]').forEach(btn=>{
      btn.hidden=!this.canOpenView(btn.dataset.view);
    });
  },
  // v4.5.24 - sem faixa "Acesso para consulta" no topo das telas. O usuario
  // somente leitura continua bloqueado: ao tentar alterar algo (abrir
  // cadastro, salvar, excluir, importar...) o clique e barrado e aparece um
  // aviso. O banco (Cloud.assertCanEdit + RLS) segue recusando gravacoes.
  READ_ONLY_MESSAGE:'Você tem acesso somente para consulta. Não é possível alterar informações.',
  isReadOnlyHere(){
    if(typeof Cloud==='undefined' || !Cloud.active()) return false;
    // v4.6.0 - a Avaliacao de desempenho tem permissao propria, conferida no banco
    if(State.view==='avaliacoes') return false;
    const store=this.primaryStore();
    if(store) return !Cloud.canEditStore(store);
    // Leitor sem nenhuma permissao de edicao: vale para qualquer tela, menos
    // Configuracoes (perfil proprio, tema e senha continuam liberados).
    return State.view!=='configuracoes' && typeof Cloud.canEditAny==='function' && !Cloud.canEditAny();
  },
  notifyReadOnly(){
    const now=Date.now();
    if(this._readOnlyToastAt && now-this._readOnlyToastAt<1500) return;
    this._readOnlyToastAt=now;
    UI.toast(this.READ_ONLY_MESSAGE,'warn',5000);
  },
  guardReadOnlyAction(event){
    if(!this.isReadOnlyHere()) return;
    const target=event.target.closest('[onclick],button,[data-crew-open],[role="button"]');
    if(!target) return;
    const code=target.getAttribute('onclick')||'';
    const mutating=target.classList.contains('btn-danger') ||
      target.hasAttribute('data-crew-open') ||
      /(?:\.form\(|purchaseForm\(|Importer\.pick\(|\.remove|\.restore|\.save|\.(?:edit|delete|del|archive|approve|reject|duplicate|import|upload|returnToDraft|reopen)(?:[A-Z][A-Za-z]*)?\()/.test(code) ||
      /(?:^|-)save$/.test(target.id||'');
    if(!mutating) return;
    event.preventDefault(); event.stopImmediatePropagation();
    this.notifyReadOnly();
  },

  goFiltered(view, projectId='', options={}){
    State.filters.project = projectId || '';
    State.filters.projects = [];
    if(view === 'planejamento'){
      Views.planejamento.projectFilter = projectId || '';
      Views.planejamento.focusUpcoming = !!options.upcoming7;
      if(options.upcoming7) Views.planejamento.mode = 'list';
    }
    this.go(view);
  },
  projectColor(projectId){
    const palette = ['#2E67FF','#00A8A7','#00B38C','#FF6C35','#5B6487','#FF2822','#8AA8FF','#A6AC1F','#008F8E','#9AA0B4'];
    const idx = Math.max(0, State.projects.findIndex(p=>p.id===projectId));
    return palette[idx % palette.length];
  },
  closeMobileMenu(){
    const sidebar = document.getElementById('sidebar');
    const app = document.getElementById('app');
    const toggle = document.getElementById('menu-toggle');
    if(sidebar) sidebar.classList.remove('open');
    if(app) app.classList.remove('menu-open');
    if(toggle) toggle.setAttribute('aria-expanded','false');
  },
  toggleMobileMenu(){
    if(window.innerWidth > 860) return;
    const sidebar = document.getElementById('sidebar');
    const app = document.getElementById('app');
    const toggle = document.getElementById('menu-toggle');
    if(!sidebar || !app) return;
    const willOpen = !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', willOpen);
    app.classList.toggle('menu-open', willOpen);
    if(toggle) toggle.setAttribute('aria-expanded', String(willOpen));
  },
  // v4.5.19 - menu recolhido no computador. Uma troca de classe por clique,
  // com trava ate o proximo quadro (clique duplo nao alterna duas vezes no
  // meio do ajuste dos graficos). A preferencia fica neste navegador.
  navCollapsedKey:'cliqueobras.navCollapsed',
  navToggleLock:false,
  updateMenuToggle(){
    const app=document.getElementById('app');
    if(!app) return;
    // v4.5.20 - no computador o botao e a aba com seta na borda do menu
    // com o menu recolhido, o nome de cada item aparece ao passar o mouse
    const navCollapsed=app.classList.contains('nav-collapsed');
    document.querySelectorAll('#nav .nav-item').forEach(item=>{
      if(navCollapsed) item.title=(item.textContent||'').trim();
      else item.removeAttribute('title');
    });
    const edge=document.getElementById('nav-collapse-toggle');
    if(edge){
      const collapsed=navCollapsed;
      edge.title=collapsed?'Expandir menu':'Recolher menu';
      edge.setAttribute('aria-label',edge.title);
      edge.setAttribute('aria-expanded',String(!collapsed));
    }
    const wrap=document.getElementById('content-wrap');
    const rb=document.getElementById('rightbar-toggle');
    if(wrap&&rb){
      const collapsed=wrap.classList.contains('rb-collapsed');
      rb.title=collapsed?'Expandir painel':'Recolher painel';
      rb.setAttribute('aria-label',rb.title);
      rb.setAttribute('aria-expanded',String(!collapsed));
    }
  },
  setNavCollapsed(collapsed,{persist=true}={}){
    const app=document.getElementById('app');
    if(!app) return;
    const next=!!collapsed;
    if(app.classList.contains('nav-collapsed')===next){ this.updateMenuToggle(); return; }
    if(this.navToggleLock) return;
    this.navToggleLock=true;
    app.classList.toggle('nav-collapsed',next);
    this.updateMenuToggle();
    if(persist){ try{ localStorage.setItem(this.navCollapsedKey,next?'1':'0'); }catch(err){} }
    const raf=typeof requestAnimationFrame==='function'?requestAnimationFrame:fn=>setTimeout(fn,16);
    raf(()=>{
      this.navToggleLock=false;
      // a largura do letreiro mudou: recalcula as copias uma vez
      const ticker=document.getElementById('finance-ticker');
      if(ticker) ticker.dataset.tickerSignature='';
      try{ this.renderTicker(); }catch(err){}
    });
  },
  toggleDesktopNav(){
    const app=document.getElementById('app');
    if(!app || window.innerWidth <= 860) return;
    this.setNavCollapsed(!app.classList.contains('nav-collapsed'));
  },
  restoreNavCollapsed(){
    let saved=false, savedRight=false;
    try{
      saved=localStorage.getItem(this.navCollapsedKey)==='1';
      savedRight=localStorage.getItem(this.rightbarCollapsedKey)==='1';
    }catch(err){}
    const app=document.getElementById('app');
    if(app) app.classList.toggle('nav-collapsed',saved);
    const wrap=document.getElementById('content-wrap');
    if(wrap) wrap.classList.toggle('rb-collapsed',savedRight);
    this.updateMenuToggle();
  },
  // v4.5.20 - painel lateral direito recolhivel (faixa de icones com contador).
  // Mesmas regras do menu esquerdo: troca instantanea, trava ate o proximo
  // quadro e preferencia guardada neste navegador.
  rightbarCollapsedKey:'cliqueobras.rightbarCollapsed',
  setRightbarCollapsed(collapsed){
    const wrap=document.getElementById('content-wrap');
    if(!wrap) return;
    const next=!!collapsed;
    if(wrap.classList.contains('rb-collapsed')===next){ this.updateMenuToggle(); return; }
    if(this.navToggleLock) return;
    this.navToggleLock=true;
    wrap.classList.toggle('rb-collapsed',next);
    this.updateMenuToggle();
    try{ localStorage.setItem(this.rightbarCollapsedKey,next?'1':'0'); }catch(err){}
    const raf=typeof requestAnimationFrame==='function'?requestAnimationFrame:fn=>setTimeout(fn,16);
    raf(()=>{ this.navToggleLock=false; });
  },
  toggleRightbar(){
    const wrap=document.getElementById('content-wrap');
    if(wrap) this.setRightbarCollapsed(!wrap.classList.contains('rb-collapsed'));
  },
  renderTicker(){
    const el = document.getElementById('finance-ticker'); if(!el) return;
    const selection=State.settings.tickerProjects;
    const selectedIds=Array.isArray(selection) ? new Set(selection) : null;
    const projects = State.projects.filter(p=>p.status !== 'Cancelado' && (!selectedIds || selectedIds.has(p.id)));
    if(!projects.length){ el.dataset.tickerSignature=''; el.innerHTML = `<div class="ticker-empty">${State.projects.length?'Nenhum projeto selecionado para o ticker financeiro':'Desempenho financeiro: nenhum projeto cadastrado'}</div>`; return; }
    const metric=State.settings.tickerMetric==='profit'?'profit':'budget_balance';
    const items = projects.map(p=>{
      const st = Biz.projectStats(p);
      const value=metric==='profit'?st.profit:st.balance;
      const positive = value >= 0;
      const label=metric==='profit'?'Lucro estimado':'Saldo orçado';
      return `<button class="ticker-item ${positive?'positive':'negative'}" onclick="Views.projetos.detail(${U.jsArg(p.id)})" title="${label} · abrir ${U.esc(U.projLabel(p))}"><b>${U.esc(p.proposal||p.name||'Projeto')}</b><span>${positive?'<svg class="ticker-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>':'<svg class="ticker-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>'} ${U.money(value)}</span></button>`;
    }).join('');
    // v4.2.5 - reconstruir o ticker reinicia a animacao do letreiro. Quando o
    // conteudo e o mesmo, deixa como esta: era o "pulo" visivel do rodape a
    // cada sincronizacao em segundo plano.
    if(el.dataset.tickerSignature===items && el.querySelector('.ticker-track')) return;
    el.dataset.tickerSignature=items;
    el.innerHTML = `<div class="ticker-track"><div class="ticker-group">${items}</div></div>`;
    requestAnimationFrame(() => {
      const track = el.querySelector('.ticker-track'), first = track && track.querySelector('.ticker-group');
      if(!track || !first) return;
      const groupWidth = Math.max(1, first.scrollWidth);
      const copies = Math.max(2, Math.ceil(el.clientWidth / groupWidth) + 2);
      track.innerHTML = Array.from({length:copies}, (_,i)=>`<div class="ticker-group" ${i?'aria-hidden="true"':''}>${items}</div>`).join('');
      track.style.setProperty('--ticker-shift', `-${groupWidth}px`);
      const duration = Math.max(16, groupWidth / 45);
      track.style.setProperty('--ticker-duration', `${duration}s`);
    });
  },
  go(view, options={}){
    if(typeof DashboardPanel!=='undefined' && DashboardPanel.active && view!=='dashboard')
      DashboardPanel.exit({render:false});
    if(!this.canOpenView(view)){
      view=this.firstAllowedView();
    }
    const changed=State.view!==view;
    if(this.historyReady && options.history!==false && changed)
      history.pushState({cliqueObras:true,view},'',`#/${view}`);
    State.view = view;
    if(typeof UI!=='undefined') UI.closeAll();
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    this.closeMobileMenu();
    this.render({resetScroll:changed || options.resetScroll===true});
  },
  render(options={}){
    // v4.5.6 - todo redesenho limpa a atualizacao da nuvem que estava em espera
    if(typeof this.settleCloudRender==='function') this.settleCloudRender(options.quiet===true);
    const content=document.getElementById('content');
    const previousScroll=content ? content.scrollTop : 0;
    const v = Views[State.view] || Views.dashboard;
    document.getElementById('page-title').textContent = v.title;
    const panelButton=document.getElementById('tv-mode-toggle');
    if(panelButton) panelButton.hidden=State.view!=='dashboard' || (typeof DashboardPanel!=='undefined'&&DashboardPanel.active);
    Dash.destroyCharts();
    v.render();
    this.renderTicker();
    this.renderRightbar();
    if(content) content.scrollTop = options.resetScroll ? 0 : previousScroll;
  },
  clearFilters(){
    State.filters = { project:'', projects:[], client:'', category:'', status:'', type:'' };
    if(Views.planejamento) Views.planejamento.projectFilter='';
    this.render();
  },
  initHistory(){
    const hash=location.hash.match(/^#\/([a-z]+)$/);
    const initial=hash && Views[hash[1]] ? hash[1] : 'dashboard';
    history.replaceState({cliqueObras:true,view:initial},'',`#/${initial}`);
    window.addEventListener('popstate',e=>{
      const view=(e.state&&e.state.view) || ((location.hash.match(/^#\/([a-z]+)$/)||[])[1]);
      if(view && Views[view]) this.go(view,{history:false});
    });
    this.historyReady=true;
    return initial;
  },

  /* Painel lateral fixo — gastos futuros */
  futureExpenseRows(){
    const ids=new Set(State.selectedProjectIds());
    return ids.size ? State.planning.filter(x=>ids.has(String(x.projectId))) : State.planning;
  },
  renderRightbar(){
    const fut = Biz.futureExpenses(this.futureExpenseRows());
    const block = (title, items) => `
      <div class="rb-section"><div class="rb-title">${title} · ${U.money(items.reduce((s,x)=>s+x.value,0))}</div>
      ${items.length ? items.slice(0,6).map(x => { const p = State.projects.find(pr=>pr.id===x.projectId); return `
        <button type="button" class="rb-item rb-item-action" onclick="Views.planejamento.form(${U.jsArg(x.id)})" title="Editar ou excluir este gasto previsto">
          <span class="rb-item-info"><b>${U.esc(x.category)}</b><small>${U.esc(p?p.proposal:'?')} · ${U.date(x.date)}</small></span>
          <span class="rb-item-value">${U.money(x.value)}</span><i data-lucide="pencil"></i></button>`; }).join('') : '<small style="color:var(--text3)">Nenhum item</small>'}</div>`;
    document.getElementById('rightbar-content').innerHTML =
      block('Hoje', fut.today) + block('Próximos 7 dias', fut.d7) +
      block('8–15 dias', fut.d15) + block('16–30 dias', fut.d30);
    const hrBox=document.getElementById('rightbar-hr');
    if(hrBox){
      try{ hrBox.innerHTML=this.hrAlertsMarkup(5); }
      catch(err){ hrBox.innerHTML=''; }
    }
    // v4.5.20 - faixa do painel recolhido: icones com contador; clicar expande.
    const rail=document.getElementById('rightbar-rail');
    if(rail){
      let hrCount=0, hrExpired=0;
      try{
        if(this.canSeeHrAlerts()){
          const alerts=CrewHR.alertsFor(RDO.crewMembers());
          hrCount=alerts.length; hrExpired=alerts.filter(item=>item.level==='expired').length;
        }
      }catch(err){}
      const soonCount=fut.today.length+fut.d7.length;
      const badge=(count,tone='')=>count?`<span class="rb-rail-count ${tone}">${count>99?'99+':count}</span>`:'';
      rail.innerHTML=`${this.canSeeHrAlerts()?`<button type="button" class="rb-rail-btn" onclick="App.setRightbarCollapsed(false)" title="Alertas de RH${hrCount?`: ${hrCount}`:''}" aria-label="Alertas de RH"><i data-lucide="bell-ring"></i>${badge(hrCount,hrExpired?'danger':'warn')}</button>`:''}
        <button type="button" class="rb-rail-btn" onclick="App.setRightbarCollapsed(false)" title="Gastos futuros (hoje e próximos 7 dias): ${soonCount}" aria-label="Gastos futuros"><i data-lucide="clock"></i>${badge(soonCount)}</button>`;
    }
    U.icons();
  },
  // v4.5.19 - alertas de RH (integracao, ASO, EPI) no painel lateral, acima
  // dos gastos futuros. So para quem enxerga Colaboradores.
  canSeeHrAlerts(){
    if(typeof CrewHR==='undefined' || typeof RDO==='undefined') return false;
    if(typeof Cloud==='undefined' || !Cloud.active()) return true;
    if(typeof Cloud.isRdoOnly==='function' && Cloud.isRdoOnly()) return false;
    return Cloud.canViewStore('crew');
  },
  hrAlertsMarkup(limit=5){
    if(!this.canSeeHrAlerts()) return '';
    const alerts=CrewHR.alertsFor(RDO.crewMembers());
    const canEdit=typeof Cloud==='undefined' || !Cloud.active() || Cloud.canEditStore('crew');
    const expired=alerts.filter(item=>item.level==='expired').length;
    const icon={aso:'stethoscope',integration:'building-2',ppe:'hard-hat'};
    const items=alerts.slice(0,limit).map(alert=>{
      const action=canEdit
        ?`UI.closeAll();Views.colaboradores.form(${U.jsArg(alert.employee.id)},${U.jsArg(alert.kind==='ppe'?'epis':'rh')})`
        :`App.go('colaboradores')`;
      return `<button type="button" class="rb-item rb-item-action rb-hr-item ${alert.level}" onclick="${action}" title="${U.esc(`${alert.employee.name||''} · ${alert.label}`)}">
        <i data-lucide="${icon[alert.kind]||'alert-triangle'}"></i>
        <span class="rb-item-info"><b>${U.esc(alert.employee.name||'Colaborador')}</b><small>${U.esc(alert.label)}</small></span>
        <span class="rb-hr-status">${U.esc(alert.status)}</span></button>`;
    }).join('');
    return `<div class="rb-section rb-hr">
      <div class="rb-title" style="font-size:.8rem;color:var(--text)"><i data-lucide="bell-ring" style="width:15px;height:15px"></i>&nbsp;Alertas de RH${alerts.length?` · ${alerts.length}`:''}</div>
      ${alerts.length?`${expired?`<small class="rb-hr-summary danger">${expired} vencido${expired===1?'':'s'}</small>`:''}${items}
      ${alerts.length>limit?`<button type="button" class="rb-hr-more" onclick="UI.closeAll();Views.colaboradores.hrAlerts()">Ver todos (${alerts.length})</button>`:''}`
      :`<small style="color:var(--text3)">Nenhum alerta.</small>`}
    </div>`;
  },
  showFutureExpenses(){
    const fut = Biz.futureExpenses(this.futureExpenseRows());
    const sections = [['Hoje',fut.today],['Próximos 7 dias',fut.d7],['8–15 dias',fut.d15],['16–30 dias',fut.d30]];
    UI.modal({
      title:'Gastos Previstos',
      body:`<div class="future-mobile-list">${this.hrAlertsMarkup(5)}${sections.map(([title,items])=>`
        <div class="rb-section"><div class="rb-title">${title} · ${U.money(items.reduce((s,x)=>s+x.value,0))}</div>
          ${items.length ? items.map(x=>{ const p=State.projects.find(pr=>pr.id===x.projectId); return `
            <button type="button" class="rb-item rb-item-action" onclick="UI.close();Views.planejamento.form(${U.jsArg(x.id)})">
              <span class="rb-item-info"><b>${U.esc(x.category)}</b><small>${U.esc(p?p.proposal:'?')} · ${U.date(x.date)}</small></span>
              <span class="rb-item-value">${U.money(x.value)}</span><i data-lucide="pencil"></i></button>`;}).join('')
            : '<small style="color:var(--text3)">Nenhum item</small>'}
        </div>`).join('')}</div>`,
      footer:`<button class="btn btn-ghost" onclick="UI.close()">Fechar</button><button class="btn btn-primary" onclick="UI.close();App.go('planejamento')"><i data-lucide="calendar-days"></i>Abrir planejamento</button>`
    });
  },

  /* Pesquisa global */
  initSearch(){
    const inp = document.getElementById('global-search');
    const box = document.getElementById('search-results');
    const clear = document.getElementById('global-search-clear');
    const run = () => {
      if(clear) clear.classList.toggle('visible',inp.value.length>0);
      const q = U.norm(inp.value);
      if(q.length < 2){ box.classList.remove('open'); return; }
      const out = [];
      State.projects.forEach(p => { if(U.norm(`${p.proposal} ${p.name} ${p.client}`).includes(q))
        out.push({icon:'hard-hat', label:U.projLabel(p), tag:'Projeto', action:()=>Views.projetos.detail(p.id)}); });
      State.clients.forEach(c => { if(U.norm(c.name).includes(q))
        out.push({icon:'building-2', label:c.name, tag:'Cliente', action:()=>Views.clientes.form(c.id)}); });
      const sups = new Set(), catsSeen = new Set();
      State.purchases.forEach(x => {
        if(x.supplier && !sups.has(x.supplier) && U.norm(x.supplier).includes(q)){ sups.add(x.supplier);
          out.push({icon:'truck', label:x.supplier, tag:'Fornecedor', action:()=>Dash.drill({supplier:x.supplier})}); }
        const categoryKey=Biz.categoryKey(x.category);
        if(categoryKey && !catsSeen.has(categoryKey) && (U.norm(x.category).includes(q) || categoryKey.includes(Biz.categoryKey(q)))){ catsSeen.add(categoryKey);
          out.push({icon:'tag', label:Biz.categoryName(x.category), tag:'Categoria', action:()=>Dash.drill({category:x.category})}); }
      });
      State.purchases.slice(0,4000).forEach(x => { if(out.length<40 && x.desc && U.norm(x.desc).includes(q))
        out.push({icon:'receipt', label:`${x.desc.slice(0,50)} · ${U.money(x.value)}`, tag:'Lançamento', action:()=>Dash.showPurchase(x.id)}); });
      const visible=out.slice(0,20);
      box.innerHTML = visible.map((r,index) =>
        `<button type="button" class="sr-item" data-search-result="${index}">
         <i data-lucide="${r.icon}" style="width:15px;height:15px;color:var(--text3)"></i>${U.esc(r.label)}<span class="tag tag-gray">${r.tag}</span></button>`).join('')
        || '<div class="sr-item">Nenhum resultado</div>';
      box.querySelectorAll('[data-search-result]').forEach(button=>{
        button.onclick=()=>{
          box.classList.remove('open');
          const item=visible[Number(button.dataset.searchResult)];
          if(item) item.action();
        };
      });
      box.classList.add('open');
      U.icons();
    };
    inp.oninput = U.debounce(run, 200);
    inp.onfocus = () => { if(inp.value.length>=2) run(); };
    if(clear) clear.onclick = () => {
      inp.value='';
      clear.classList.remove('visible');
      box.classList.remove('open');
      box.innerHTML='';
      inp.focus();
    };
    document.addEventListener('click', e => { if(!e.target.closest('#global-search-wrap')) box.classList.remove('open'); });
  },

  /* Drag & drop nas zonas de importação */
  bindDropZone(id, kind){
    const dz = document.getElementById(id); if(!dz) return;
    dz.onclick = () => Importer.pick(kind);
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('drag'); };
    dz.ondragleave = () => dz.classList.remove('drag');
    dz.ondrop = e => {
      e.preventDefault(); dz.classList.remove('drag');
      const file = e.dataTransfer.files[0];
      if(file) Importer.handle(file, kind);
    };
  },

  applyTheme(t){
    document.documentElement.dataset.theme = t;
    // v4.5.23 - barra de status do PWA/celular acompanha o tema escolhido no sistema
    document.querySelectorAll('meta[name="theme-color"]').forEach(meta=>{ meta.setAttribute('content', t==='dark'?'#000000':'#fcfcfc'); });
    const btn = document.querySelector('#theme-toggle i');
    document.getElementById('theme-toggle').innerHTML = `<i data-lucide="${t==='dark'?'sun':'moon'}"></i>`;
    U.icons();
    if(State.view === 'dashboard') this.render(); // re-renderiza gráficos com novas cores
  },
  toggleTheme(){
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    State.setSetting('theme', t); this.applyTheme(t);
  },
  applyBranding(){
    const userName=document.getElementById('sidebar-user-name');
    const orgName=document.getElementById('sidebar-org-name');
    if(typeof Cloud!=='undefined' && Cloud.active()){
      const current=Cloud.user()||{};
      const email=String(current.email||'');
      const displayName=String((current.user_metadata&&current.user_metadata.full_name)||email.split('@')[0]||'Usuário');
      if(userName) userName.textContent=displayName;
      if(orgName) orgName.textContent=(Cloud.organization()||{}).name || State.settings.companyName || 'Organização';
    }else{
      if(userName) userName.textContent='CliqueObras';
      if(orgName) orgName.textContent=State.settings.companyName || 'Gestão de obras';
    }
    const safeLogo=U.safeImageSrc(State.settings.companyLogo);
    const profileAvatar=typeof Cloud!=='undefined'&&Cloud.active()&&typeof Cloud.profileAvatarUrl==='function'
      ? Cloud.profileAvatarUrl() : '';
    const box = document.getElementById('company-logo-box');
    if(box){
      const source=profileAvatar||safeLogo||'assets/logo-clique.png';
      const isProfile=!!profileAvatar;
      // v4.2.5 - so recria a imagem quando ela realmente mudou. Antes, a
      // checagem de acesso de 1 em 1 minuto reescrevia este bloco e a logo
      // piscava na barra lateral a cada minuto.
      const signature=`${isProfile?'p':'l'}|${source}`;
      if(box.dataset.brandSignature!==signature){
        box.dataset.brandSignature=signature;
        box.style.background='transparent';
        box.innerHTML=`<img src="${U.esc(source)}" class="${isProfile?'profile-avatar-image':'logo-clean'}" alt="${isProfile?'Foto do perfil':'Logo da empresa'}">`;
      }
    }
    if(typeof Cloud!=='undefined'&&Cloud.active()&&Cloud.profileAvatarPath()&&!profileAvatar){
      Cloud.loadProfileAvatar().then(()=>{
        this.applyBranding();
        if(State.view==='configuracoes') Views.configuracoes.render();
      }).catch(()=>{});
    }
  },
  applyStorageStatus(){
    const el=document.getElementById('storage-status'); if(!el) return;
    if(typeof Cloud!=='undefined' && Cloud.active()){
      const pending=Cloud.pendingCount();
      const org=Cloud.organization();
      el.textContent=`v4.6.0 · ${org?org.name:'nuvem conectada'}${pending?` · ${pending} pendente(s)`:''}`;
    }else el.textContent='v4.6.0 · dados locais';
  },
  showCloudLogin(){
    this.bootShield('auth-gate');
    const old=document.getElementById('cloud-login'); if(old) old.remove();
    const el=document.createElement('div'); el.id='cloud-login'; el.className='cloud-login';
    el.innerHTML=`<div class="cloud-login-card">
      <div class="cloud-login-brand"><div class="brand-logo"><img src="assets/logo-clique.png" alt="Clique Obras"></div><div><h2>Entrar no Clique Obras</h2></div></div>
      <form id="cloud-login-form">
        <div><label>E-mail</label><input id="cloud-email" type="email" autocomplete="username" required></div>
        <div><label>Senha</label><input id="cloud-password" type="password" autocomplete="current-password" required></div>
        <div id="cloud-login-error" class="cloud-login-error"></div>
        <button class="btn btn-primary" id="cloud-login-submit" type="submit"><i data-lucide="log-in"></i>Entrar</button>
      </form>
      <p style="margin-top:14px"></p>
    </div>`;
    document.body.appendChild(el); U.icons();
    document.getElementById('cloud-login-form').onsubmit=async e=>{
      e.preventDefault();
      const btn=document.getElementById('cloud-login-submit'), error=document.getElementById('cloud-login-error');
      error.classList.remove('open'); btn.disabled=true; btn.textContent='Entrando…';
      try{
        await Cloud.signIn(document.getElementById('cloud-email').value.trim(),document.getElementById('cloud-password').value);
        location.reload();
      }catch(err){
        error.textContent=err.message||'Não foi possível entrar.'; error.classList.add('open');
        btn.disabled=false; btn.innerHTML='<i data-lucide="log-in"></i>Entrar'; U.icons();
      }
    };
  },
  async syncCloudNow(showToast=true,options={}){
    if(typeof Cloud==='undefined' || !Cloud.active()) return;
    if(typeof UI!=='undefined' && UI.isModalOpen()) return;
    // v4.2.5 - uma sincronizacao de cada vez. Antes, cada evento da nuvem podia
    // comecar uma leitura completa por cima da anterior (a carga do Omie grava
    // centenas de registros seguidos) e cada uma redesenhava a tela.
    if(this.syncInFlight){ this.syncQueued=true; return this.syncInFlight; }
    const run=async()=>{
      try{
        if(showToast) UI.loading(true,'Sincronizando com a nuvem…');
        await DB.syncFromCloud({background:!showToast}); await State.reload();
        this.lastCloudRefresh=Date.now();
        if(showToast){ UI.loading(false); UI.toast('Base sincronizada com a nuvem','success'); }
        this.applyStorageStatus();
        if(options.render!==false) this.render();
      }catch(err){
        if(showToast){ UI.loading(false); UI.toast('Falha ao sincronizar: '+U.esc(err.message),'error',7000); }
      }
    };
    this.syncInFlight=run();
    try{ await this.syncInFlight; }
    finally{ this.syncInFlight=null; }
    if(this.syncQueued){
      this.syncQueued=false;
      await this.syncCloudNow(false,options);
    }
  },
  /* v4.5.16 - a tela NAO se atualiza mais sozinha com dados da nuvem.
     Historico: ate a v4.5.5 cada mudanca vinda de outro usuario/aparelho (ou da
     carga do Omie) redesenhava a tela na hora - a tela "piscava e reiniciava".
     A v4.5.6 trocou isso por um aviso "Ha dados novos da nuvem / Atualizar",
     que passou a aparecer o tempo todo. Pedido de 13/11/2026: nem uma coisa nem
     outra.
     Agora a sincronizacao de fundo continua (a copia local e o State ficam em
     dia, entao uma janela de edicao aberta depois ja usa o dado novo e as
     gravacoes nao trabalham sobre base velha), mas a tela aberta NAO e
     redesenhada. O que chegou da nuvem aparece quando a pessoa recarrega a
     pagina (F5), abre outra tela do menu ou faz algo que ja redesenha a tela
     (salvar, filtrar). Nenhum aviso aparece.
     O modo Painel/TV continua se atualizando sozinho: ele tem o proprio ciclo
     de 2 min (modules/dashboard/panel-tv.js), que nao passa por aqui. */
  async backgroundCloudSync(){
    await this.syncCloudNow(false,{render:false});
  },
  settleCloudRender(quiet){
    const content=typeof document!=='undefined' && document.getElementById('content');
    // a classe fica ate o proximo redesenho normal: tira-la antes reiniciaria a animacao
    if(content) content.classList.toggle('co-quiet-render',!!quiet);
    if(typeof Chart!=='undefined' && Chart.defaults){
      if(quiet){
        if(this._chartAnimation===undefined) this._chartAnimation=Chart.defaults.animation;
        Chart.defaults.animation=false;
        setTimeout(()=>{ if(this._chartAnimation!==undefined){ Chart.defaults.animation=this._chartAnimation; this._chartAnimation=undefined; } },0);
      }
    }
  },
  // v4.2.5 - qual tabela mudou no evento recebido do Realtime
  changedStoreOf(payload){
    const row=payload && ((payload.new && payload.new.store!=null) ? payload.new : payload.old);
    return (row && row.store) ? String(row.store) : '';
  },
  // v4.2.5 - as mudancas da nuvem sao agrupadas: espera 1,2s de silencio (no
  // maximo 10s de espera total) e faz UMA leitura. Com a aba em segundo plano
  // nada e lido; a leitura acontece quando ela volta a ficar visivel.
  // v4.5.16 - a leitura so atualiza os dados; a tela aberta nao e redesenhada.
  scheduleRealtimeSync(change={}){
    if(change.kind==='membership'){
      this.validateCloudAccess();
      return;
    }
    const store=this.changedStoreOf(change.payload);
    if(store) this.realtimeChangedStores.add(store);
    if(typeof document!=='undefined' && document.hidden){
      this.realtimeDirty=true;
      return;
    }
    const now=Date.now();
    if(!this.realtimeBurstStart) this.realtimeBurstStart=now;
    clearTimeout(this.realtimeSyncTimer);
    const attempt=async()=>{
      if(typeof UI!=='undefined' && UI.isModalOpen()){
        this.realtimeSyncTimer=setTimeout(attempt,1000);
        return;
      }
      this.realtimeChangedStores=new Set();
      this.realtimeBurstStart=0;
      this.realtimeDirty=false;
      await this.backgroundCloudSync();
      if(change.kind==='organization') this.applyBranding();
    };
    const waited=now-this.realtimeBurstStart;
    this.realtimeSyncTimer=setTimeout(attempt,Math.max(200,Math.min(1200,10000-waited)));
  },
  async validateCloudAccess(silent=true){
    if(typeof Cloud==='undefined' || !Cloud.active()) return false;
    try{
      const result=await Cloud.refreshOrganizationContext();
      this.accessCheckFailures=0;
      if(result.changed){
        location.reload();
        return false;
      }
      this.applyBranding();
      // v4.6.0 - liberacao/retirada do avaliador sem precisar recarregar
      if(typeof Reviews!=='undefined')
        Reviews.maybeRefreshContext().then(()=>this.applyNavigationPermissions()).catch(()=>{});
      return true;
    }catch(err){
      if(err && err.code==='NO_ORGANIZATION_ACCESS'){
        // v4.2.5 - uma unica resposta vazia (falha momentanea de rede ou do
        // token) nao derruba mais a sessao: so sai depois de duas seguidas.
        this.accessCheckFailures=(this.accessCheckFailures||0)+1;
        if(silent && this.accessCheckFailures<2) return false;
        this.accessCheckFailures=0;
        try{ await DB.clearLocalCache(); }catch(e){}
        await Cloud.signOut();
        location.reload();
        return false;
      }
      if(!silent && typeof UI!=='undefined')
        UI.toast('Não foi possível validar o acesso à organização: '+U.esc(err.message||err),'warn',6000);
      return false;
    }
  },
  logoutCloud(){
    UI.confirm('Sair da conta da nuvem neste aparelho?',async()=>{
      UI.loading(true,'Conferindo alterações pendentes…');
      try{
        if(Cloud.pendingCount()){
          await DB.syncFromCloud();
          if(Cloud.pendingCount()) throw new Error('Ainda existem alterações aguardando sincronização.');
        }
        await DB.clearLocalCache();
        await Cloud.signOut();
        location.reload();
      }catch(err){
        UI.loading(false);
        UI.toast('Saída interrompida para proteger seus dados: '+U.esc(err.message),'error',8000);
      }
    },false);
  },

  _booted:false,
  // Tela de recuperação: qualquer falha de carregamento vira uma mensagem clara com ações
  /* v4.5.5 — porta única da trava de boot (ver css/auth.css).
     `'auth-gate'` = login na tela, sistema escondido atrás.
     `null` = pode mostrar o sistema. **Todo caminho que termina em tela tem
     que passar por aqui**, senão a página fica invisível até a rede de
     segurança de 20 s do `index.html`. */
  bootShield(state){
    const root=document.documentElement;
    if(!root||!root.classList) return;
    root.classList.remove('boot-shield','auth-gate');
    if(state) root.classList.add(state);
  },
  fatal(err){
    try{ UI.loading(false); }catch(e){}
    try{ this.bootShield(null); }catch(e){}
    const msg = (err && (err.message || err.toString())) || 'Erro desconhecido';
    let el = document.getElementById('fatal-screen');
    if(!el){ el = document.createElement('div'); el.id = 'fatal-screen'; document.body.appendChild(el); }
    el.innerHTML = `<div style="position:fixed;inset:0;z-index:900;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:20px">
      <div class="card" style="max-width:540px">
        <h2 style="color:var(--red);margin-bottom:10px">Não foi possível carregar o sistema</h2>
        <div class="import-log" style="margin-bottom:14px">${U.esc(msg)}</div>
        <p style="font-size:.85rem;color:var(--text2);margin-bottom:14px">Seus dados continuam salvos no banco local deste navegador. Tente as opções abaixo:</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" onclick="location.reload()">Tentar novamente</button>
          <button class="btn btn-ghost" onclick="App.recoverRemoveLogo()">Remover logo da empresa</button>
          <button class="btn btn-ghost" onclick="App.recoverExport()">Exportar backup de segurança</button>
          <button class="btn btn-ghost" onclick="document.getElementById('fatal-screen').remove()">Continuar mesmo assim</button>
        </div></div></div>`;
  },
  // Remove apenas a logo salva (caso esteja corrompida ou grande demais) e recarrega
  recoverRemoveLogo(){
    const rq = indexedDB.open('ccf_obras');
    rq.onsuccess = e => {
      const d = e.target.result;
      try{
        const del = d.transaction('settings','readwrite').objectStore('settings').delete('companyLogo');
        del.onsuccess = () => { d.close(); location.reload(); };
        del.onerror = () => alert('Falha ao remover a logo.');
      }catch(err){ alert('Falha: ' + err.message); }
    };
    rq.onerror = () => alert('Não foi possível abrir o banco de dados.');
  },
  // Backup de emergência direto do IndexedDB, sem depender do restante do app
  recoverExport(){
    const rq = indexedDB.open('ccf_obras');
    rq.onsuccess = e => {
      const d = e.target.result;
      const data = {app:'ccf_obras', version:1, exportedAt:new Date().toISOString()};
      const names = Array.from(d.objectStoreNames); let done = 0;
      if(!names.length) return alert('Banco vazio.');
      names.forEach(n => {
        const r = d.transaction(n).objectStore(n).getAll();
        r.onsuccess = () => { data[n] = r.result; if(++done === names.length){
          const blob = new Blob([JSON.stringify(data)], {type:'application/json'});
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'backup-recuperacao.json'; a.click();
        }};
      });
    };
    rq.onerror = () => alert('Não foi possível abrir o banco de dados.');
  },

  async repairApprovedRdoCostsV401(){
    if(State.settings.rdoCostRepairV401===true) return 0;
    const cloudActive=typeof Cloud!=='undefined'&&Cloud.active();
    if(cloudActive&&!['owner','admin'].includes(Cloud.role())) return 0;
    let repaired=0;
    if(cloudActive){
      repaired=Number(await Cloud.repairRdoCosts())||0;
      await DB.syncFromCloud();
      await State.reload();
    }else{
      for(const rdo of State.rdos.filter(item=>item&&item.status==='Aprovado')){
        const financial=State.rdoFinancial.find(item=>String(item.rdoId||item.id)===String(rdo.id));
        const costTotal=Math.round((Number(financial&&financial.costTotal)||0)*100)/100;
        if(!(costTotal>0)) continue;
        const purchaseId=`rdo-cost-${rdo.id}`;
        const existing=State.purchases.find(item=>String(item.id)===purchaseId);
        const valid=existing&&String(existing.projectId)===String(rdo.projectId)
          &&String(existing.category)==='Mão de Obra'
          &&String(existing.sourceRdoId)===String(rdo.id)
          &&Math.abs((Number(existing.value)||0)-costTotal)<=0.01;
        if(valid) continue;
        await DB.put('purchases',{
          id:purchaseId,projectId:String(rdo.projectId),date:rdo.date,
          category:'Mão de Obra',desc:`Custo da mão de obra · ${rdo.number||rdo.id}`,
          supplier:'Equipe própria',value:costTotal,source:'rdo-cost',sourceType:'labor',
          sourceRdoId:String(rdo.id),abatido:false,createdAt:Date.now(),repairedByVersion:'4.0.1'
        });
        repaired++;
      }
      if(repaired) await State.reload();
    }
    await State.setSetting('rdoCostRepairV401',true);
    return repaired;
  },

  async init(){
   try{
    let repairedRdoCosts=0;
    UI.loading(true, 'Carregando banco de dados…');
    // Bibliotecas de CDN ausentes (sem internet/bloqueio) não podem travar o sistema
    const missing = [];
    if(typeof XLSX === 'undefined') missing.push('SheetJS (planilhas)');
    if(typeof Chart === 'undefined') missing.push('Chart.js (gráficos)');
    // Lucide (ícones) carrega com fallback próprio e é apenas cosmético
    // Se o banco não abrir em 12s (ex.: outra aba bloqueando), mostra recuperação
    await Promise.race([ DB.open(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Tempo esgotado ao abrir o banco de dados. Feche outras abas deste sistema e clique em "Tentar novamente".')), 12000)) ]);
    if(typeof Cloud!=='undefined' && Cloud.requested() && !Cloud.configured())
      throw new Error('A nuvem está marcada como ativa, mas a URL ou a Publishable key em config/cloud-config.js é inválida.');
    if(typeof Cloud!=='undefined' && Cloud.configured()){
      const signedIn=await Cloud.ensureSession();
      if(!signedIn){
        UI.loading(false);
        this.showCloudLogin(typeof Cloud.accessDeniedMessage==='function' ? Cloud.accessDeniedMessage() : '');
        return;
      }
      UI.loading(true,'Sincronizando base na nuvem…');
      await DB.syncFromCloud();
      this.lastCloudRefresh=Date.now();
    }
    await State.reload();
    // v4.2.18 - jornada padrao para o encarregado, que nao le o store settings
    try{ if(typeof RDO!=='undefined'&&typeof RDO.loadRemoteShiftDefaults==='function') await RDO.loadRemoteShiftDefaults(); }catch(error){}
    try{ repairedRdoCosts=await this.repairApprovedRdoCostsV401(); }catch(error){
      if(typeof console!=='undefined') console.warn('A reparação de custos dos RDOs será tentada novamente no próximo acesso.',error);
    }
    try{ await State.ensurePlanningHistory(); }catch(error){
      if(typeof console!=='undefined') console.warn('Histórico do planejamento será normalizado na próxima sincronização.',error);
    }
    // Auto-correção (em segundo plano): logo salva sem redimensionar é reduzida
    try{
      const lg = State.settings.companyLogo || '';
      if(lg.length > 400000){
        U.resizeImage(lg).then(small => {
          if(small && small.length < lg.length)
            State.setSetting('companyLogo', small).then(() => App.applyBranding());
        });
      }
    }catch(e){}
    // Snapshot diário automático: cópia compacta dos dados no localStorage,
    // independente do IndexedDB — segunda camada de proteção contra perda
    try{
      const last = +localStorage.getItem('ccf_snap_time') || 0;
      if(Date.now() - last > 86400000 && (State.purchases.length || State.projects.length)){
        const snap = JSON.stringify({ app:'ccf_obras', exportedAt:new Date().toISOString(),
          projects:State.projects, budgets:State.budgets, purchases:State.purchases,
          planning:State.planning, clients:State.clients.map(({logo, ...c}) => c),
          categories:State.categories, measurements:State.measurements,
          rdos:State.rdos, crew:State.crew, labor_rates:State.laborRates,
          rdo_financial:State.rdoFinancial, planning_history:State.planningHistory,
          workforce_status:State.workforceStatus,
          settings:Object.entries(State.settings).filter(([k]) => !['companyLogo','pdfLetterhead'].includes(k)).map(([id, value]) => ({id, value})) });
        if(snap.length < 4500000){
          localStorage.setItem('ccf_snap', snap);
          localStorage.setItem('ccf_snap_time', String(Date.now()));
        }
      }
    }catch(e){}
    UI.loading(false);
    if(repairedRdoCosts>0) setTimeout(()=>UI.toast(`${repairedRdoCosts} custo(s) de RDO aprovado foram restaurados no realizado.`, 'success', 8500),350);
    if(missing.length) setTimeout(() => UI.toast('Bibliotecas não carregadas: ' + missing.join(', ') + '. Verifique sua conexão com a internet e recarregue a página.', 'warn', 10000), 600);
    // v4.6.0 - contexto da Avaliacao de desempenho (menu e acesso do avaliador).
    // Nunca trava a abertura: falhou ou demorou, o menu so nao aparece.
    try{
      if(typeof Reviews!=='undefined')
        await Promise.race([Reviews.loadContext(), new Promise(resolve=>setTimeout(resolve,6000))]);
    }catch(error){}
    this.applyNavigationPermissions();
    document.querySelectorAll('.nav-item[data-view]').forEach(b => b.onclick = () => this.go(b.dataset.view));
    const logout=document.getElementById('nav-logout');
    if(logout) logout.onclick=()=>this.logoutCloud();
    document.getElementById('theme-toggle').onclick = () => this.toggleTheme();
    document.getElementById('future-toggle').onclick = () => this.showFutureExpenses();
    const panelButton=document.getElementById('tv-mode-toggle');
    if(panelButton) panelButton.onclick=()=>DashboardPanel.enter();
    if(typeof DashboardPanel!=='undefined') DashboardPanel.init();
    // v4.5.19 - no computador o botao recolhe/expande o menu (faixa de icones,
    // ver css/components.css). No celular (<=860px) continua abrindo/fechando
    // o menu por cima, como antes.
    this.restoreNavCollapsed();
    const navEdge=document.getElementById('nav-collapse-toggle');
    if(navEdge) navEdge.onclick=()=>{
      try{ this.toggleDesktopNav(); }
      catch(err){ UI.toast('Erro ao alternar o menu: ' + U.esc(err.message||err), 'error', 6000); }
    };
    const rightEdge=document.getElementById('rightbar-toggle');
    if(rightEdge) rightEdge.onclick=()=>{
      try{ this.toggleRightbar(); }
      catch(err){ UI.toast('Erro ao alternar o painel: ' + U.esc(err.message||err), 'error', 6000); }
    };
    document.getElementById('menu-toggle').onclick = () => {
      try{
        if(window.innerWidth > 860) this.toggleDesktopNav();
        else this.toggleMobileMenu();
      }
      catch(err){ UI.toast('Erro ao alternar o menu: ' + U.esc(err.message||err), 'error', 6000); }
    };
    const backdrop = document.getElementById('mobile-menu-backdrop');
    if(backdrop) backdrop.onclick = () => this.closeMobileMenu();
    window.addEventListener('resize', () => { if(window.innerWidth > 860) this.closeMobileMenu(); this.updateMenuToggle(); });
    document.addEventListener('keydown', e => {
      if(typeof DashboardPanel!=='undefined' && DashboardPanel.active){
        if(e.key==='Escape'){ e.preventDefault(); DashboardPanel.exit(); return; }
        if(e.key==='ArrowRight'){ e.preventDefault(); DashboardPanel.next(); return; }
        if(e.key==='ArrowLeft'){ e.preventDefault(); DashboardPanel.previous(); return; }
        if(e.key===' '){ e.preventDefault(); DashboardPanel.togglePause(); return; }
      }
      if(e.key==='Escape') this.closeMobileMenu();
    });
    // v4.5.24 - o bloqueio vale tambem para janelas (modais) e barra lateral.
    document.addEventListener('click',e=>this.guardReadOnlyAction(e),true);
    this.initSearch();
    this.applyTheme(State.settings.theme || 'light');
    this.applyBranding();
    this.applyStorageStatus();
    if(typeof Cloud!=='undefined' && Cloud.active()){
      await Cloud.startRealtime(change=>this.scheduleRealtimeSync(change));
      clearInterval(this.accessCheckTimer);
      this.accessCheckTimer=setInterval(()=>this.validateCloudAccess(true),60000);
    }
    // A preferência navCollapsed salva em versões anteriores é ignorada de
    // propósito: o menu no desktop agora é sempre visível (estabilidade).
    /* Só aqui o sistema pode aparecer: sessão confirmada, base sincronizada e
       a primeira tela prestes a ser desenhada. */
    this.bootShield(null);
    const initialView=this.initHistory();
    this.go(initialView,{history:false});
    // v4.2.10 - aviso de boas-vindas removido a pedido do usuario.
    // Se os ícones carregarem depois do boot (fallback de CDN), aplica-os na tela atual
    let iconTries = 0;
    const iconTimer = setInterval(() => {
      if(typeof lucide !== 'undefined'){ U.icons(); clearInterval(iconTimer); }
      else if(++iconTries > 20) clearInterval(iconTimer);
    }, 500);
    this._booted = true;
    window.addEventListener('online',()=>{
      if(Cloud.active()) this.syncCloudNow(false,{render:false})
        .then(()=>Cloud.startRealtime(change=>this.scheduleRealtimeSync(change)))
        .then(()=>this.applyStorageStatus())
        .catch(()=>{});
    });
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden || !Cloud.active() || UI.isModalOpen()) return;
      // v4.2.5 - ao voltar para a aba: sincroniza se algo mudou na nuvem
      // enquanto ela estava em segundo plano, ou se a copia local ficou velha.
      const stale=Date.now()-this.lastCloudRefresh>120000;
      if(!this.realtimeDirty && !stale) return;
      this.realtimeChangedStores=new Set();
      this.realtimeDirty=false;
      this.backgroundCloudSync();
    });
   }catch(err){ this.fatal(err); }
  }
};

/* Erros nunca ficam invisíveis: antes do boot exibem a tela de recuperação;
   depois do boot viram notificação discreta */
window.addEventListener('error', e => {
  try{ UI.toast('Erro: ' + U.esc((e.error && e.error.message) || e.message), 'error', 7000); }catch(x){}
});

window.addEventListener('unhandledrejection', e => {
  try{ UI.toast('Erro: ' + U.esc((e.reason && e.reason.message) || String(e.reason)), 'error', 7000); }catch(x){}
});

window.addEventListener('DOMContentLoaded', () => App.init());
