/**
 * Autoavaliação pelo link (autoavaliacao.html) - v4.6.0
 *
 * Página pública, sem login. Usa só a Publishable key e duas funções do
 * banco feitas para isso (clique_obras_self_review_open / _submit), que
 * conferem o código do link, a validade e o uso único. O código fica no
 * fragmento da URL (#t=...), que o navegador não envia a nenhum servidor.
 */
(function(){
  'use strict';
  var cfg=window.CLIQUE_OBRAS_CLOUD||{};
  var SCALE=[[4,'Ótimo'],[3,'Bom'],[2,'Regular'],[1,'Baixo'],[0,'Não se aplica']];
  var state={token:'',data:null,step:0,answers:{},texts:{strengths:'',improvements:'',support:''},sending:false};
  var $=function(id){ return document.getElementById(id); };

  function esc(value){
    return String(value==null?'':value).replace(/[&<>"']/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function cycleLabel(cycle){
    var m=String(cycle||'').match(/^(\d{4})-([12])$/);
    return m?m[2]+'º semestre '+m[1]:'';
  }
  function fmtDate(value){
    var d=new Date(value);
    if(isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR')+' às '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  }
  function readToken(){
    var hash=String(location.hash||'').replace(/^#/,'');
    var m=hash.match(/(?:^|&)t=([^&]+)/);
    var token=m?decodeURIComponent(m[1]):'';
    return /^[A-Za-z0-9_-]{20,80}$/.test(token)?token:'';
  }
  function storageKey(){ return 'cliqueobras.autoavaliacao.'+state.token.slice(0,12); }
  function saveProgress(){
    try{ localStorage.setItem(storageKey(),JSON.stringify({step:state.step,answers:state.answers,texts:state.texts})); }catch(e){}
  }
  function loadProgress(){
    try{
      var saved=JSON.parse(localStorage.getItem(storageKey())||'null');
      if(saved&&typeof saved==='object'){
        state.answers=saved.answers&&typeof saved.answers==='object'?saved.answers:{};
        state.texts=Object.assign(state.texts,saved.texts||{});
        state.step=Number(saved.step)||0;
      }
    }catch(e){}
  }
  function clearProgress(){ try{ localStorage.removeItem(storageKey()); }catch(e){} }

  function rpc(name,body){
    var url=String(cfg.url||'').replace(/\/+$/,'');
    if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)||!cfg.publishableKey)
      return Promise.reject(new Error('Sistema indisponível no momento.'));
    return fetch(url+'/rest/v1/rpc/'+name,{
      method:'POST',
      headers:{'apikey':cfg.publishableKey,'Content-Type':'application/json'},
      body:JSON.stringify(body)
    }).then(function(res){
      return res.text().then(function(text){
        var data=null;
        try{ data=text?JSON.parse(text):null; }catch(e){}
        if(!res.ok){
          var msg=data&&(data.message||data.msg||data.error)||'Não foi possível concluir. Tente novamente.';
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  function setHeader(){
    var d=state.data||{};
    $('sa-org').textContent=[d.organization,cycleLabel(d.cycle)].filter(Boolean).join(' · ')||'CliqueObras';
    var total=(d.criteria||[]).length+1;
    var inItems=state.step>=1&&state.step<=total;
    $('sa-pos').textContent=inItems?state.step+' de '+total:'';
    $('sa-progress').hidden=!inItems;
    $('sa-progress-bar').style.width=(inItems?Math.round(state.step/total*100):0)+'%';
  }
  function footer(buttons){
    var foot=$('sa-foot');
    if(!buttons){ foot.hidden=true; foot.innerHTML=''; return; }
    foot.hidden=false;
    foot.innerHTML=buttons;
  }
  function closedScreen(title,text,icon){
    $('sa-body').innerHTML='<div class="sa-center"><span class="sa-icon '+(icon||'')+'" aria-hidden="true">'+(icon==='ok'
      ?'<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>'
      :'<svg viewBox="0 0 24 24"><path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4"/></svg>')+'</span>'
      +'<h1>'+esc(title)+'</h1><p class="sa-muted">'+text+'</p></div>';
    footer(null);
    $('sa-pos').textContent=''; $('sa-progress').hidden=true;
  }

  function render(){
    var d=state.data; var criteria=d.criteria||[]; var total=criteria.length;
    setHeader();
    var body=$('sa-body');
    if(state.step===0){
      body.innerHTML='<div class="sa-pad"><h1>Olá'+(d.firstName?', '+esc(d.firstName):'')+'. Como você avalia o seu trabalho neste semestre?</h1>'
        +'<p class="sa-muted">São '+total+' itens, os mesmos que o seu líder avalia, e 3 perguntas abertas. Leva uns 5 minutos.</p>'
        +'<ul class="sa-info"><li>Responda com sinceridade: não existe resposta certa.</li><li>Suas respostas são vistas pelo seu líder e pelo RH.</li>'
        +'<li>Depois de enviar, não dá para alterar e este link é encerrado.</li>'
        +(d.expiresAt?'<li>Este link vale até '+esc(fmtDate(d.expiresAt))+'.</li>':'')+'</ul></div>';
      footer('<button type="button" class="sa-btn sa-primary" id="sa-next">Começar</button>');
    }else if(state.step<=total){
      var c=criteria[state.step-1];
      var current=Object.prototype.hasOwnProperty.call(state.answers,c.id)?Number(state.answers[c.id]):null;
      body.innerHTML='<div class="sa-pad"><span class="sa-kicker">'+(c.group==='operacional'?'Fatores operacionais':'Fatores comportamentais')+' · item '+state.step+'</span>'
        +'<h1>'+esc(c.title)+'</h1><p class="sa-muted">'+esc(c.text||'')+'</p>'
        +'<div class="sa-options" role="radiogroup" aria-label="'+esc(c.title)+'">'
        +SCALE.map(function(s){
          var on=current===s[0];
          return '<button type="button" role="radio" aria-checked="'+on+'" class="sa-option'+(on?' on':'')+'" data-value="'+s[0]+'"><span>'+(s[0]===0?'–':s[0])+'</span><b>'+s[1]+'</b></button>';
        }).join('')+'</div></div>';
      footer('<button type="button" class="sa-btn" id="sa-prev">Anterior</button><button type="button" class="sa-btn sa-primary" id="sa-next">Próximo</button>');
      Array.prototype.forEach.call(body.querySelectorAll('.sa-option'),function(btn){
        btn.onclick=function(){
          state.answers[c.id]=Number(btn.dataset.value);
          saveProgress();
          Array.prototype.forEach.call(body.querySelectorAll('.sa-option'),function(x){ var on=x===btn; x.classList.toggle('on',on); x.setAttribute('aria-checked',String(on)); });
          setTimeout(function(){ if(state.step<=total&&criteria[state.step-1]===c){ state.step++; saveProgress(); render(); window.scrollTo(0,0); } },220);
        };
      });
    }else if(state.step===total+1){
      body.innerHTML='<div class="sa-pad"><h1>Para terminar</h1>'
        +'<label class="sa-field">O que você faz de melhor? *<textarea id="sa-strengths" rows="3" maxlength="2000">'+esc(state.texts.strengths)+'</textarea></label>'
        +'<label class="sa-field">Onde você quer melhorar? *<textarea id="sa-improvements" rows="3" maxlength="2000">'+esc(state.texts.improvements)+'</textarea></label>'
        +'<label class="sa-field">Que apoio você precisa do líder ou da empresa?<textarea id="sa-support" rows="3" maxlength="2000">'+esc(state.texts.support)+'</textarea></label>'
        +'<p class="sa-warn">Ao enviar, suas respostas ficam registradas e <b>não podem mais ser alteradas</b>. Este link deixa de funcionar.</p></div>';
      footer('<button type="button" class="sa-btn" id="sa-prev">Anterior</button><button type="button" class="sa-btn sa-primary" id="sa-send">Enviar autoavaliação</button>');
      ['strengths','improvements','support'].forEach(function(key){
        var el=$('sa-'+key);
        el.oninput=function(){ state.texts[key]=el.value; saveProgress(); };
      });
    }
    var prev=$('sa-prev'), next=$('sa-next'), send=$('sa-send');
    if(prev) prev.onclick=function(){ state.step=Math.max(0,state.step-1); saveProgress(); render(); window.scrollTo(0,0); };
    if(next) next.onclick=function(){
      if(state.step>=1&&state.step<=total){
        var item=criteria[state.step-1];
        if(!Object.prototype.hasOwnProperty.call(state.answers,item.id)){ toast('Escolha uma opção para continuar.'); return; }
      }
      state.step++; saveProgress(); render(); window.scrollTo(0,0);
    };
    if(send) send.onclick=submit;
  }

  function toast(text){
    var el=document.createElement('div');
    el.className='sa-toast'; el.setAttribute('role','status'); el.textContent=text;
    document.body.appendChild(el);
    setTimeout(function(){ el.remove(); },3200);
  }

  function submit(){
    if(state.sending) return;
    var criteria=state.data.criteria||[];
    var missing=criteria.filter(function(c){ return !Object.prototype.hasOwnProperty.call(state.answers,c.id); });
    if(missing.length){
      state.step=criteria.indexOf(missing[0])+1; render();
      toast('Falta responder: '+missing[0].title+'.');
      return;
    }
    if(!state.texts.strengths.trim()||!state.texts.improvements.trim()){ toast('Responda o que você faz de melhor e onde quer melhorar.'); return; }
    if(!window.confirm('Enviar a autoavaliação? Depois do envio não é possível alterar.')) return;
    state.sending=true;
    var btn=$('sa-send'); if(btn){ btn.disabled=true; btn.textContent='Enviando…'; }
    var answers={};
    criteria.forEach(function(c){ answers[c.id]=Number(state.answers[c.id]); });
    rpc('clique_obras_self_review_submit',{
      link_token:state.token,answers:answers,
      strengths:state.texts.strengths.trim(),improvements:state.texts.improvements.trim(),support_needed:state.texts.support.trim()
    }).then(function(res){
      clearProgress();
      closedScreen('Autoavaliação enviada',
        'Obrigado'+(state.data.firstName?', '+esc(state.data.firstName):'')+'. Suas respostas foram registradas'+(res&&res.submittedAt?' em '+esc(fmtDate(res.submittedAt)):'')
        +' e já estão com o seu líder.<br><br>Este link foi encerrado. Você pode fechar esta página.','ok');
    }).catch(function(err){
      state.sending=false;
      if(btn){ btn.disabled=false; btn.textContent='Enviar autoavaliação'; }
      var msg=String(err&&err.message||err);
      if(/já foi enviada|cancelado|venceu|inválido|desligada/i.test(msg)){ clearProgress(); closedScreen('Este link não está mais disponível',esc(msg)+'<br><br>Precisa corrigir algo? Fale com o seu líder.'); }
      else toast(msg);
    });
  }

  function start(){
    state.token=readToken();
    if(!state.token){
      closedScreen('Link inválido','Confira se o link foi copiado inteiro. Se o problema continuar, peça um novo link ao seu líder.');
      $('sa-org').textContent='CliqueObras';
      return;
    }
    rpc('clique_obras_self_review_open',{link_token:state.token}).then(function(data){
      var status=data&&data.status;
      $('sa-org').textContent=(data&&data.organization)||'CliqueObras';
      if(status==='ok'){
        state.data=data;
        loadProgress();
        var total=(data.criteria||[]).length+1;
        if(state.step>total) state.step=total;
        render();
        return;
      }
      clearProgress();
      var texts={
        used:['Este link não está mais disponível','A autoavaliação deste link já foi enviada'+(data.usedAt?' em '+esc(fmtDate(data.usedAt)):'')+' e não pode ser respondida de novo.'],
        expired:['Este link venceu','O prazo para responder terminou. Peça um novo link ao seu líder.'],
        revoked:['Este link foi cancelado','O líder ou o RH cancelou este link. Se ainda precisar responder, peça um novo.'],
        disabled:['Autoavaliação indisponível','A autoavaliação está desligada no momento. Fale com o seu líder.'],
        invalid:['Link inválido','Confira se o link foi copiado inteiro. Se o problema continuar, peça um novo link ao seu líder.']
      };
      var t=texts[status]||texts.invalid;
      closedScreen(t[0],t[1]+(status==='used'?'<br><br>Precisa corrigir algo? Fale com o seu líder.':''));
    }).catch(function(err){
      closedScreen('Não foi possível abrir','Verifique sua conexão com a internet e tente de novo.<br><small>'+esc(err&&err.message||'')+'</small>');
    });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
})();
