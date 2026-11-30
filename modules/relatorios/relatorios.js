/**
 * Módulo Relatórios (relatorios.js)
 *
 * Responsabilidades:
 * - tela de relatórios e geração de arquivos (via utils/export.js)
 *
 * Dependências:
 * - utils/export.js (Exports)
 * - custos (Biz)
 * - database
 * - utils
 *
 * Não modificar:
 * - custos
 * - compras
 */

Views.relatorios = {
  title:'Relatórios',
  render(){
    $c().innerHTML = `
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">
        ${[['projects','Relatório de Projetos','Indicadores completos por obra: orçado, realizado, projeção, margem e saúde.','hard-hat'],
           ['purchases','Relatório Financeiro','Todos os lançamentos de compras com fornecedor, categoria e datas.','wallet'],
           ['budgets','Relatório de Orçamentos','Orçado por projeto e categoria com pesos percentuais.','calculator']]
          .map(([store,title,desc,icon])=>`
          <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
            <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--blue-soft);color:var(--blue);display:flex;align-items:center;justify-content:center"><i data-lucide="${icon}"></i></span>
            <h3>${title}</h3></div>
            
            <button class="btn btn-ghost btn-sm" onclick="Exports.table('${store}')"><i data-lucide="download"></i>Exportar</button></div>`).join('')}

        <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
          <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--red-soft);color:var(--red);display:flex;align-items:center;justify-content:center"><i data-lucide="alert-triangle"></i></span>
          <h3>Desvios Negativos</h3></div>
          
          <button class="btn btn-ghost btn-sm" onclick="Views.relatorios.negativeDeviationForm()"><i data-lucide="filter"></i>Selecionar projetos</button></div>
        <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
          <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--green-soft);color:var(--green);display:flex;align-items:center;justify-content:center"><i data-lucide="printer"></i></span>
          <h3>Dashboard em PDF</h3></div>
          
          <button class="btn btn-ghost btn-sm" onclick="App.go('dashboard');setTimeout(()=>Exports.toPDF(),600)"><i data-lucide="file-down"></i>Gerar PDF</button></div>
        <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
          <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--blue-soft);color:var(--blue);display:flex;align-items:center;justify-content:center"><i data-lucide="calendar-range"></i></span>
          <h3>Histórico de Alocações</h3></div>
          
          <button class="btn btn-ghost btn-sm" onclick="Views.relatorios.allocationHistoryForm()"><i data-lucide="download"></i>Gerar relatório</button></div>
        <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
          <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--amber-soft);color:var(--amber);display:flex;align-items:center;justify-content:center"><i data-lucide="calendar-clock"></i></span>
          <h3>Gastos projetados por categoria</h3></div>
          
          <button class="btn btn-ghost btn-sm" onclick="Views.relatorios.projectedForm()"><i data-lucide="filter"></i>Gerar relatório</button></div>
        <div class="card"><div style="display:flex;gap:11px;align-items:center;margin-bottom:16px">
          <span style="width:38px;height:38px;border-radius:var(--radius-md);background:var(--green-soft);color:var(--green);display:flex;align-items:center;justify-content:center"><i data-lucide="file-spreadsheet"></i></span>
          <h3>Banco completo (Excel)</h3></div>
          
          <button class="btn btn-ghost btn-sm" onclick="Views.relatorios.fullExcel()"><i data-lucide="download"></i>Exportar Excel</button></div>
      </div>`;
    U.icons();
  },
  // v4.5.24 - "Exportar banco (Excel)" saiu da tela de Backup (removida) e
  // veio para Relatorios. Mesmo conteudo e mesmo nome de arquivo de antes.
  fullExcel(){
    if(typeof XLSX==='undefined') return UI.toast('Biblioteca de planilhas indisponível. Recarregue a página.','error',6000);
    const wb = XLSX.utils.book_new();
    ['projects','budgets','purchases'].forEach(s => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(Exports.rows(s))), s));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(State.planning)), 'planning');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(State.measurements)), 'measurements');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(State.rdos)), 'rdos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(RDO.crewMembers())), 'crew');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(RDO.crewRoles())), 'crew_roles');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Exports.spreadsheetRows(State.clients.map(({logo,...c})=>c))), 'clients');
    XLSX.writeFile(wb, `banco-completo-${U.isoDate(new Date())}.xlsx`);
    UI.toast('Banco exportado em Excel', 'success');
  },
  // ---------------------------------------------------------------------------
  // v4.6.2 - Gastos projetados por categoria (Planejamento), com descricao e
  // observacoes de cada item. Usa os mesmos numeros do Dashboard:
  //   saldo projetado = planning.value (o que ainda falta realizar);
  //   planejado inicial = originalValue (ou saldo + realizado, nos antigos);
  //   realizado = realizedAmount (abatido por compras/RDOs).
  // So le dados; nada e gravado.
  // ---------------------------------------------------------------------------
  PROJECTED_STATUS:{pending:'A realizar',partial:'Parcial',consumed:'Realizado'},
  projectedForm(){
    if(typeof Cloud!=='undefined'&&Cloud.active()&&!Cloud.canViewStore('planning'))
      return UI.toast('Seu usuário não tem acesso ao Planejamento.','warn',5000);
    const withPlanning=new Set(State.planning.map(x=>String(x.projectId)));
    const projects=State.projects.filter(p=>withPlanning.has(String(p.id)))
      .sort((a,b)=>U.projLabel(a).localeCompare(U.projLabel(b),'pt-BR'));
    if(!projects.length) return UI.toast('Nenhum projeto com planejamento cadastrado.','warn',5000);
    const categories=[...new Set(State.planning.map(x=>Biz.categoryName(String(x.category||'').trim()||'Sem categoria')))]
      .sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const active=p=>!['Cancelado','Concluído'].includes(p.status);
    UI.modal({title:'Gastos projetados por categoria',wide:true,body:`
      <div class="form-grid">
        <div><label>Data inicial</label><input id="proj-rep-from" type="date"></div>
        <div><label>Data final</label><input id="proj-rep-to" type="date"></div>
        <div><label>Categoria</label><select id="proj-rep-category"><option value="">Todas as categorias</option>${categories.map(c=>`<option>${U.esc(c)}</option>`).join('')}</select></div>
        <div><label>Itens</label><select id="proj-rep-scope"><option value="open">Só com saldo a realizar</option><option value="all">Todos (inclui já realizados)</option></select></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin:14px 0 8px"><b style="flex:1">Projetos</b>
        <button class="btn btn-ghost btn-sm" type="button" onclick="document.querySelectorAll('.proj-rep-project').forEach(x=>x.checked=true)">Marcar todos</button>
        <button class="btn btn-ghost btn-sm" type="button" onclick="document.querySelectorAll('.proj-rep-project').forEach(x=>x.checked=false)">Limpar</button></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;max-height:320px;overflow:auto">${projects.map(p=>`<label class="card" style="padding:10px;display:flex;align-items:center;gap:9px;cursor:pointer"><input class="proj-rep-project" type="checkbox" style="width:18px;height:18px;flex:none;margin:0" value="${U.esc(p.id)}" ${active(p)?'checked':''}><span><b>${U.esc(p.proposal||'Projeto')}</b><br><small style="color:var(--text3)">${U.esc(p.name||p.client||'')}${p.status?` · ${U.esc(p.status)}`:''}</small></span></label>`).join('')}</div>
      <p style="margin-top:10px;font-size:.8rem;color:var(--text3)">Saldo projetado é o que ainda falta realizar do planejamento (o mesmo valor que o Dashboard chama de projetado). Obras concluídas e canceladas começam desmarcadas.</p>`,
      footer:`<button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-ghost" onclick="Views.relatorios.exportProjected('xlsx')"><i data-lucide="file-spreadsheet"></i>Exportar Excel</button><button class="btn btn-primary" onclick="Views.relatorios.exportProjected('pdf')"><i data-lucide="file-down"></i>Gerar PDF</button>`});
  },
  projectedFilters(){
    const val=id=>(document.getElementById(id)||{}).value||'';
    return {
      projectIds:[...document.querySelectorAll('.proj-rep-project:checked')].map(x=>String(x.value)),
      from:val('proj-rep-from'),to:val('proj-rep-to'),category:val('proj-rep-category'),scope:val('proj-rep-scope')||'open'
    };
  },
  projectedData(filters){
    const round=v=>Math.round((Number(v)||0)*100)/100;
    const ids=new Set(filters.projectIds);
    const items=State.planning.filter(x=>ids.has(String(x.projectId))).map(x=>{
      const balance=round(x.value);
      const realized=round(Math.max(0,Number(x.realizedAmount)||0));
      const hasOriginal=x.originalValue!==''&&x.originalValue!=null&&Number.isFinite(Number(x.originalValue));
      const initial=round(hasOriginal?Number(x.originalValue):balance+realized);
      const project=State.projects.find(p=>String(p.id)===String(x.projectId))||{};
      const status=x.consumptionStatus||(balance<=0&&realized>0?'consumed':realized>0?'partial':'pending');
      return {id:x.id,category:Biz.categoryName(String(x.category||'').trim()||'Sem categoria'),
        project:U.projLabel(project),proposal:project.proposal||'',date:String(x.date||'').slice(0,10),
        description:String(x.desc||'').trim(),notes:String(x.notes||'').trim(),
        initial,realized,balance,status:this.PROJECTED_STATUS[status]||status};
    }).filter(x=>(!filters.from||(x.date&&x.date>=filters.from))&&(!filters.to||(x.date&&x.date<=filters.to)))
      .filter(x=>!filters.category||x.category===filters.category)
      .filter(x=>filters.scope==='all'||x.balance>0);
    const groups=new Map();
    items.forEach(x=>{
      const g=groups.get(x.category)||{category:x.category,items:[],initial:0,realized:0,balance:0};
      g.items.push(x); g.initial+=x.initial; g.realized+=x.realized; g.balance+=x.balance;
      groups.set(x.category,g);
    });
    const list=[...groups.values()].map(g=>({...g,initial:round(g.initial),realized:round(g.realized),balance:round(g.balance),
      items:g.items.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||a.project.localeCompare(b.project,'pt-BR'))}))
      .sort((a,b)=>b.balance-a.balance||a.category.localeCompare(b.category,'pt-BR'));
    const total={items:items.length,initial:round(list.reduce((s,g)=>s+g.initial,0)),realized:round(list.reduce((s,g)=>s+g.realized,0)),balance:round(list.reduce((s,g)=>s+g.balance,0))};
    return {groups:list,total};
  },
  projectedFilterText(filters){
    const parts=[];
    const chosen=State.projects.filter(p=>filters.projectIds.includes(String(p.id)));
    parts.push(chosen.length<=4?`Projetos: ${chosen.map(p=>p.proposal||U.projLabel(p)).join(', ')}`:`${chosen.length} projetos`);
    if(filters.from||filters.to) parts.push(`Período: ${filters.from?U.date(filters.from):'início'} a ${filters.to?U.date(filters.to):'fim'}`);
    parts.push(filters.category?`Categoria: ${filters.category}`:'Todas as categorias');
    parts.push(filters.scope==='all'?'Inclui itens já realizados':'Só itens com saldo a realizar');
    return parts.join(' · ');
  },
  async exportProjected(kind){
    const filters=this.projectedFilters();
    if(!filters.projectIds.length) return UI.toast('Selecione pelo menos um projeto.','warn');
    if(filters.from&&filters.to&&filters.from>filters.to) return UI.toast('A data inicial é maior que a final.','warn');
    const data=this.projectedData(filters);
    if(!data.total.items) return UI.toast('Nenhum gasto projetado com esses filtros.','warn',5000);
    const stamp=U.isoDate(new Date());
    if(kind==='xlsx'){
      if(typeof XLSX==='undefined') return UI.toast('Biblioteca de planilhas indisponível. Recarregue a página.','error',6000);
      const pct=v=>data.total.balance>0?Math.round(v/data.total.balance*10000)/100:0;
      const summary=data.groups.map(g=>({'Categoria':g.category,'Itens':g.items.length,'Planejado inicial':g.initial,'Realizado (abatido)':g.realized,'Saldo projetado':g.balance,'% do saldo':pct(g.balance)}));
      summary.push({'Categoria':'TOTAL','Itens':data.total.items,'Planejado inicial':data.total.initial,'Realizado (abatido)':data.total.realized,'Saldo projetado':data.total.balance,'% do saldo':data.total.balance>0?100:0});
      const detail=[];
      data.groups.forEach(g=>{
        g.items.forEach(x=>detail.push({'Categoria':g.category,'Projeto':x.project,'Data':x.date?U.date(x.date):'','Descrição':x.description,'Observações':x.notes,'Situação':x.status,'Planejado inicial':x.initial,'Realizado (abatido)':x.realized,'Saldo projetado':x.balance}));
        detail.push({'Categoria':`Subtotal ${g.category}`,'Projeto':'','Data':'','Descrição':'','Observações':'','Situação':'','Planejado inicial':g.initial,'Realizado (abatido)':g.realized,'Saldo projetado':g.balance});
      });
      const wb=XLSX.utils.book_new();
      const ws1=XLSX.utils.json_to_sheet(Exports.spreadsheetRows(summary));
      ws1['!cols']=[{wch:34},{wch:8},{wch:18},{wch:20},{wch:18},{wch:12}];
      const ws2=XLSX.utils.json_to_sheet(Exports.spreadsheetRows(detail));
      ws2['!cols']=[{wch:30},{wch:34},{wch:12},{wch:40},{wch:46},{wch:12},{wch:18},{wch:20},{wch:18}];
      const ws3=XLSX.utils.json_to_sheet([{'Filtros':this.projectedFilterText(filters)},{'Filtros':`Gerado em ${U.date(stamp)}`}]);
      ws3['!cols']=[{wch:120}];
      XLSX.utils.book_append_sheet(wb,ws1,'Resumo por categoria');
      XLSX.utils.book_append_sheet(wb,ws2,'Detalhado');
      XLSX.utils.book_append_sheet(wb,ws3,'Filtros');
      XLSX.writeFile(wb,`gastos-projetados-${stamp}.xlsx`);
      UI.close(); UI.toast(`${data.total.items} item(ns) em ${data.groups.length} categoria(s) exportados.`,'success');
      return;
    }
    try{
      UI.loading(true,'Gerando PDF…');
      const blob=await this.projectedPdf(data,filters);
      UI.loading(false);
      UI.close();
      Pdf.deliver(blob,`gastos-projetados-${stamp}.pdf`,{title:'Gastos projetados'});
    }catch(err){
      UI.loading(false);
      UI.toast('Não foi possível gerar o PDF: '+U.esc(err.message||err),'error',7000);
    }
  },
  async projectedPdf(data,filters){
    const header=State.settings||{};
    const companyName=String(header.companyName||'CliqueObras');
    const letterheadSrc=U.safeImageSrc(header.pdfLetterhead||'');
    const logoSrc=U.safeImageSrc(header.companyLogo||'')||'assets/logo-clique.png';
    const doc=await Pdf.create('landscape');
    const T=value=>Pdf.text(value);
    const page={w:297,h:210,m:12};
    const left=page.m,right=page.w-page.m,width=right-left;
    const ink=[11,31,58],muted=[102,112,133],line=[223,228,234],soft=[245,247,250];
    const letterhead=letterheadSrc?await Pdf.imageData(letterheadSrc,{maxSide:1800,quality:.85}):null;
    const logo=await Pdf.imageData(logoSrc,{maxSide:300,quality:.9});
    const painted=new Set();
    const paint=()=>{
      const number=doc.getCurrentPageInfo().pageNumber;
      if(painted.has(number)) return;
      painted.add(number);
      if(letterhead) Pdf.drawContain(doc,letterhead,0,0,page.w,page.h,'top');
    };
    paint();
    const money=v=>T(U.money2(v));
    const font=(size,style='normal',color=ink)=>{ doc.setFont('helvetica',style); doc.setFontSize(size); doc.setTextColor(...color); };
    let y=page.m;
    if(logo) Pdf.drawContain(doc,logo,left,y,12,12);
    font(12.5,'bold'); doc.text(doc.splitTextToSize(T(companyName),150).slice(0,1),left+15,y+5);
    font(7,'normal',muted); doc.text(T('RELATÓRIO DE GASTOS PROJETADOS POR CATEGORIA'),left+15,y+9.5);
    font(7,'normal',muted); doc.text(T(`Emitido em ${U.date(U.isoDate(new Date()))}`),right,y+5,{align:'right'});
    y+=15;
    doc.setDrawColor(...ink); doc.setLineWidth(.6); doc.line(left,y,right,y);
    y+=5;
    font(7.5,'normal',muted);
    const filterLines=doc.splitTextToSize(T(this.projectedFilterText(filters)),width);
    doc.text(filterLines,left,y); y+=filterLines.length*3.6+2;
    const facts=[['Saldo projetado',money(data.total.balance)],['Planejado inicial',money(data.total.initial)],['Realizado (abatido)',money(data.total.realized)],['Categorias',String(data.groups.length)],['Itens',String(data.total.items)]];
    const boxW=(width-2*(facts.length-1))/facts.length;
    facts.forEach(([label,value],index)=>{
      const x=left+index*(boxW+2);
      doc.setDrawColor(...line); doc.setLineWidth(.25); doc.roundedRect(x,y,boxW,12,2,2,'S');
      font(6,'normal',muted); doc.text(T(label.toUpperCase()),x+2.5,y+4.3);
      font(9,'bold'); doc.text(value,x+2.5,y+9);
    });
    y+=17;
    const base={theme:'grid',margin:{left,right:page.m,top:page.m+4,bottom:page.m+8},willDrawPage:paint,
      styles:{font:'helvetica',fontSize:7.4,cellPadding:1.8,textColor:ink,lineColor:line,lineWidth:.2,valign:'top',overflow:'linebreak'},
      headStyles:{fillColor:soft,textColor:ink,fontStyle:'bold',fontSize:7}};
    const pct=v=>data.total.balance>0?`${(v/data.total.balance*100).toFixed(1).replace('.',',')}%`:'—';
    Pdf.table(doc,{...base,startY:y,
      head:[['Categoria','Itens','Planejado inicial','Realizado (abatido)','Saldo projetado','% do saldo']],
      body:[...data.groups.map(g=>[T(g.category),String(g.items.length),money(g.initial),money(g.realized),money(g.balance),pct(g.balance)]),
        [{content:'TOTAL',styles:{fontStyle:'bold'}},{content:String(data.total.items),styles:{fontStyle:'bold'}},{content:money(data.total.initial),styles:{fontStyle:'bold'}},{content:money(data.total.realized),styles:{fontStyle:'bold'}},{content:money(data.total.balance),styles:{fontStyle:'bold'}},{content:data.total.balance>0?'100%':'—',styles:{fontStyle:'bold'}}]],
      columnStyles:{1:{halign:'center',cellWidth:14},2:{halign:'right',cellWidth:34},3:{halign:'right',cellWidth:34},4:{halign:'right',cellWidth:34},5:{halign:'right',cellWidth:22}}});
    y=(doc.lastAutoTable&&doc.lastAutoTable.finalY||y)+7;
    const body=[];
    data.groups.forEach(g=>{
      body.push([{content:T(`${g.category}  ·  ${g.items.length} item(ns)  ·  saldo ${U.money2(g.balance)}`),colSpan:7,styles:{fillColor:[232,238,255],fontStyle:'bold',fontSize:7.6}}]);
      g.items.forEach(x=>body.push([T(x.project),x.date?U.date(x.date):'—',T(x.description||'—'),T(x.notes||'—'),T(x.status),money(x.initial),money(x.balance)]));
    });
    if(y>page.h-40){ doc.addPage(); paint(); y=page.m+4; }
    Pdf.table(doc,{...base,startY:y,
      head:[['Projeto','Data','Descrição','Observações','Situação','Planejado inicial','Saldo projetado']],
      body,
      columnStyles:{0:{cellWidth:46},1:{cellWidth:18},2:{cellWidth:62},3:{cellWidth:'auto'},4:{cellWidth:18},5:{halign:'right',cellWidth:28},6:{halign:'right',cellWidth:28}}});
    const total=doc.getNumberOfPages();
    for(let index=1;index<=total;index++){
      doc.setPage(index);
      font(6.5,'normal',muted);
      doc.text(T('Gastos projetados por categoria · saldo = o que ainda falta realizar do planejamento'),left,page.h-7);
      doc.text(`Página ${index} de ${total}`,right,page.h-7,{align:'right'});
    }
    return doc.output('blob');
  },
  negativeDeviationForm(){
    const projects = State.projects.filter(p=>p.status!=='Cancelado');
    UI.modal({title:'Relatório de Desvios Negativos', wide:true, body:`
      
      <div style="display:flex;gap:8px;margin-bottom:10px"><button class="btn btn-ghost btn-sm" onclick="document.querySelectorAll('.neg-proj').forEach(x=>x.checked=true)">Marcar todos</button><button class="btn btn-ghost btn-sm" onclick="document.querySelectorAll('.neg-proj').forEach(x=>x.checked=false)">Limpar</button></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;max-height:420px;overflow:auto">${projects.map(p=>`<label class="card" style="padding:10px;display:flex;align-items:center;gap:9px;cursor:pointer"><input class="neg-proj" type="checkbox" value="${U.esc(p.id)}" ${State.filters.project===p.id?'checked':''}><span><b>${U.esc(p.proposal||'Projeto')}</b><small style="display:block;color:var(--text3)">${U.esc(p.name||'')}</small></span></label>`).join('')}</div>`,
      footer:`<button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-primary" onclick="Views.relatorios.exportNegativeDeviations()"><i data-lucide="download"></i>Exportar análise</button>`});
  },
  exportNegativeDeviations(){
    const ids = [...document.querySelectorAll('.neg-proj:checked')].map(x=>x.value);
    if(!ids.length) return UI.toast('Selecione pelo menos um projeto', 'warn');
    const rows=[];
    ids.forEach(id=>{
      const p=State.projects.find(x=>x.id===id); if(!p) return;
      Biz.categoryStats([p]).filter(c=>c.balance<0).forEach(c=>rows.push({
        Projeto:p.proposal||'', Nome:p.name||'', Categoria:c.name,
        'Orçado':c.budget, 'Realizado':c.spent, 'Projetado':c.projected,
        'Comprometido':c.committed, 'Desvio Negativo':c.balance,
        '% Comprometido':c.committedPct
      }));
    });
    if(!rows.length) return UI.toast('Os projetos selecionados não possuem desvios negativos', 'success', 5000);
    const ws=XLSX.utils.json_to_sheet(Exports.spreadsheetRows(rows));
    ws['!cols']=[{wch:12},{wch:30},{wch:28},{wch:16},{wch:16},{wch:16},{wch:16},{wch:18},{wch:18}];
    const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Desvios Negativos');
    XLSX.writeFile(wb,`desvios-negativos-${U.isoDate(new Date())}.xlsx`);
    UI.close(); UI.toast(`${rows.length} desvio(s) negativo(s) exportado(s)`, 'success');
  },
  allocationHistoryForm(){
    const projects=State.projects.slice().sort((a,b)=>U.projLabel(a).localeCompare(U.projLabel(b),'pt-BR'));
    const today=U.isoDate(new Date());
    UI.modal({title:'Histórico de Alocações',body:`
      
      <div class="form-grid">
        <div class="full"><label>Projeto</label><select id="allocation-project"><option value="">Todos os projetos</option>${projects.map(project=>`<option value="${U.esc(project.id)}">${U.esc(U.projLabel(project))}</option>`).join('')}</select></div>
        <div><label>Data inicial *</label><input id="allocation-date-from" type="date" value="${U.esc(today)}"></div>
        <div><label>Data final *</label><input id="allocation-date-to" type="date" value="${U.esc(today)}"></div>
        <div class="full"><label>Status do RDO</label><select id="allocation-status"><option value="">Todos os status</option><option>Rascunho</option><option>Enviado</option><option>Aprovado</option><option>Devolvido</option></select></div>
      </div>`,footer:`<button class="btn btn-ghost" onclick="UI.close()">Cancelar</button><button class="btn btn-primary" onclick="Views.relatorios.exportAllocationHistory()"><i data-lucide="download"></i>Exportar Excel</button>`});
  },
  // v4.2.18 - sabado e domingo passam a trazer apenas o que foi lancado no
  // RDO: ociosidade, folgas e ferias sao apuradas somente de segunda a sexta.
  allocationHistoryWeekend(date){
    const dia=String(date||'').slice(0,10);
    if(typeof RDO!=='undefined'&&typeof RDO.dayType==='function'){
      const tipo=RDO.dayType(dia,false);
      return tipo==='saturday'||tipo==='sunday';
    }
    const match=dia.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!match) return false;
    const semana=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3]))).getUTCDay();
    return semana===0||semana===6;
  },
  allocationHistoryDates(filters={}){
    const from=String(filters.dateFrom||''),to=String(filters.dateTo||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to) return [];
    const start=new Date(`${from}T00:00:00Z`),end=new Date(`${to}T00:00:00Z`);
    const days=Math.floor((end-start)/86400000)+1;
    if(days<1||days>366) return [];
    return Array.from({length:days},(_,index)=>new Date(start.getTime()+index*86400000).toISOString().slice(0,10));
  },
  allocationHistoryRows(filters={}){
    const rows=[];
    const occupied=new Set();
    const key=(date,employeeId)=>`${String(date||'').slice(0,10)}|${String(employeeId||'')}`;
    (Array.isArray(State.rdos)?State.rdos:[]).forEach(rdo=>{
      const project=State.projects.find(item=>String(item.id)===String(rdo.projectId));
      if(filters.projectId&&String(rdo.projectId)!==String(filters.projectId)) return;
      if(filters.dateFrom&&String(rdo.date||'')<filters.dateFrom) return;
      if(filters.dateTo&&String(rdo.date||'')>filters.dateTo) return;
      if(filters.status&&String(rdo.status||'Rascunho')!==filters.status) return;
      (Array.isArray(rdo.entries)?rdo.entries:[]).forEach(entry=>{
        const employeeId=String(entry.employeeId||'');
        if(!employeeId) return;
        const employee=State.crew.find(item=>String(item.id)===String(entry.employeeId))||{};
        const role=typeof RDO!=='undefined'&&typeof RDO.displayRoleFor==='function'
          ?RDO.displayRoleFor(rdo.projectId,entry)
          :entry.commercialRole||entry.internalRole||employee.internalRole||'';
        const absent=typeof RDO!=='undefined'&&typeof RDO.isAbsent==='function'
          ?RDO.isAbsent(entry)
          :String(entry.attendanceStatus||'').toLowerCase()==='absent';
        rows.push({
          employeeId,
          projectId:String(rdo.projectId||''),projectLabel:project?U.projLabel(project):'Projeto não localizado',
          date:String(rdo.date||''),employeeName:entry.employeeName||employee.name||'Colaborador',
          registration:entry.employeeRegistration||employee.registration||'',role,situation:absent?'Falta':'Alocado',
          start:entry.start||'',end:entry.end||'',breakMinutes:Number(entry.breakMinutes)||0,
          regular:Number(entry.regular)||0,overtime50:Number(entry.overtime50)||0,
          overtime100:Number(entry.overtime100)||0,nightHours:Number(entry.nightHours)||0,
          holiday:rdo.isHoliday===true,status:rdo.status||'Rascunho',rdoNumber:rdo.number||rdo.id||''
        });
        // v4.5.20 - falta lancada no RDO num dia coberto por atestado sai como "Atestado"
        if(absent&&typeof CrewHR!=='undefined'&&CrewHR.leaveOn(employee,rdo.date)) rows[rows.length-1].situation='Atestado';
        occupied.add(key(rdo.date,employeeId));
      });
    });
    if(!filters.projectId&&!filters.status){
      // v4.2.18 - ferias: nos dias cobertos por um periodo o colaborador entra
      // como "Ferias" e nao como "Ocioso", sem custo de ociosidade.
      const crewList=(Array.isArray(State.crew)?State.crew:[]).filter(item=>item&&item.recordType!=='role');
      this.allocationHistoryDates(filters).forEach(date=>{
        if(this.allocationHistoryWeekend(date)) return;
        crewList.forEach(employee=>{
          if(typeof RDO==='undefined'||typeof RDO.onVacation!=='function'||!RDO.onVacation(employee,date)) return;
          const employeeId=String(employee.id||'');
          if(!employeeId||occupied.has(key(date,employeeId))) return;
          rows.push({
            employeeId,projectId:'',projectLabel:'',date,employeeName:employee.name||'Colaborador',registration:employee.registration||'',
            role:employee.internalRole||'',situation:'Férias',start:'',end:'',breakMinutes:0,
            regular:0,overtime50:0,overtime100:0,nightHours:0,holiday:false,status:'',rdoNumber:''
          });
          occupied.add(key(date,employeeId));
        });
      });
      // v4.5.20 - atestados (crew.medicalLeaves): dias uteis cobertos entram
      // como "Atestado", sem custo de ociosidade. Ferias tem prioridade.
      if(typeof CrewHR!=='undefined'){
        this.allocationHistoryDates(filters).forEach(date=>{
          if(this.allocationHistoryWeekend(date)) return;
          crewList.forEach(employee=>{
            if(!CrewHR.leaveOn(employee,date)) return;
            const employeeId=String(employee.id||'');
            if(!employeeId||occupied.has(key(date,employeeId))) return;
            if(typeof RDO!=='undefined'&&typeof RDO.crewActiveOn==='function'&&!RDO.crewActiveOn(employee,date)) return;
            rows.push({
              employeeId,projectId:'',projectLabel:'',date,employeeName:employee.name||'Colaborador',registration:employee.registration||'',
              role:employee.internalRole||'',situation:'Atestado',start:'',end:'',breakMinutes:0,
              regular:0,overtime50:0,overtime100:0,nightHours:0,holiday:false,status:'',rdoNumber:''
            });
            occupied.add(key(date,employeeId));
          });
        });
      }
      (Array.isArray(State.workforceStatus)?State.workforceStatus:[]).filter(item=>item&&item.status==='day_off').forEach(item=>{
        const date=String(item.date||'').slice(0,10),employeeId=String(item.employeeId||'');
        if(!employeeId||occupied.has(key(date,employeeId))) return;
        if(this.allocationHistoryWeekend(date)) return;
        if(filters.dateFrom&&date<filters.dateFrom) return;
        if(filters.dateTo&&date>filters.dateTo) return;
        const employee=State.crew.find(row=>String(row.id)===employeeId)||{};
        rows.push({
          employeeId,projectId:'',projectLabel:'',date,
          employeeName:item.employeeName||employee.name||'Colaborador',registration:item.employeeRegistration||employee.registration||'',
          role:item.internalRole||employee.internalRole||'',situation:'Folga',start:'',end:'',breakMinutes:0,
          regular:0,overtime50:0,overtime100:0,nightHours:0,holiday:false,status:'',rdoNumber:''
        });
        occupied.add(key(date,employeeId));
      });
      // v4.2.8 - a disponibilidade passa a ser avaliada dia a dia: quem tem
      // "Inativo a partir de" preenchido continua sendo apurado como ocioso nos
      // dias anteriores a essa data e some a partir dela. Sem a data, o inativo
      // segue fora do relatorio como antes.
      const activeCrew=(Array.isArray(State.crew)?State.crew:[]).filter(item=>item&&item.recordType!=='role');
      const availableOn=(employee,date)=>typeof RDO!=='undefined'&&typeof RDO.crewActiveOn==='function'
        ?RDO.crewActiveOn(employee,date)
        :employee.active!==false;
      this.allocationHistoryDates(filters).forEach(date=>{
        if(this.allocationHistoryWeekend(date)) return;
        activeCrew.forEach(employee=>{
          if(!availableOn(employee,date)) return;
          const employeeId=String(employee.id||'');
          if(!employeeId||occupied.has(key(date,employeeId))) return;
          rows.push({
            employeeId,projectId:'',projectLabel:'',date,employeeName:employee.name||'Colaborador',registration:employee.registration||'',
            role:employee.internalRole||'',situation:'Ocioso',start:'',end:'',breakMinutes:0,
            regular:8.8,overtime50:0,overtime100:0,nightHours:0,holiday:false,status:'',rdoNumber:''
          });
        });
      });
    }
    return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.projectLabel.localeCompare(b.projectLabel,'pt-BR')||a.employeeName.localeCompare(b.employeeName,'pt-BR'));
  },
  exportAllocationHistory(){
    const filters={
      projectId:document.getElementById('allocation-project')?.value||'',
      dateFrom:document.getElementById('allocation-date-from')?.value||'',
      dateTo:document.getElementById('allocation-date-to')?.value||'',
      status:document.getElementById('allocation-status')?.value||''
    };
    if(!filters.dateFrom||!filters.dateTo)
      return UI.toast('Informe a data inicial e a data final.','warn',5500);
    if(filters.dateFrom>filters.dateTo)
      return UI.toast('A data inicial não pode ser posterior à data final.','warn',5500);
    if(!this.allocationHistoryDates(filters).length)
      return UI.toast('O período do relatório deve ter no máximo 366 dias.','warn',6000);
    const source=this.allocationHistoryRows(filters);
    if(!source.length) return UI.toast('Nenhuma alocação encontrada para os filtros informados.','warn',5500);
    const rows=source.map(row=>({
      Projeto:row.projectLabel,Dia:U.date(row.date),Colaborador:row.employeeName,'Matrícula':row.registration,
      'Função':row.role,'Situação':row.situation,Entrada:['Falta','Folga','Ocioso','Férias','Atestado'].includes(row.situation)?'':row.start,'Saída':['Falta','Folga','Ocioso','Férias','Atestado'].includes(row.situation)?'':row.end,'Intervalo':['Falta','Folga','Ocioso','Férias','Atestado'].includes(row.situation)?'':U.durationMinutes(row.breakMinutes),
      'Horas normais':row.regular,'HE 50%':row.overtime50,'HE 100%':row.overtime100,
      'Adicional noturno (h)':row.nightHours,Feriado:row.holiday?'Sim':'Não','Status do RDO':row.status,'Número do RDO':row.rdoNumber
    }));
    const ws=XLSX.utils.json_to_sheet(Exports.spreadsheetRows(rows));
    ws['!cols']=[{wch:34},{wch:12},{wch:28},{wch:14},{wch:24},{wch:12},{wch:10},{wch:10},{wch:12},{wch:15},{wch:11},{wch:12},{wch:21},{wch:10},{wch:18},{wch:18}];
    if(ws['!ref']) ws['!autofilter']={ref:ws['!ref']};
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'Histórico de Alocações');
    XLSX.writeFile(wb,`historico-alocacoes-${U.isoDate(new Date())}.xlsx`);
    UI.close(); UI.toast(`${rows.length} registro(s) de equipe exportado(s).`,'success',5000);
  }
};
