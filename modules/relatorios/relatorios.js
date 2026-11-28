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
