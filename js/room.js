// KoLaboranci © 2026 CappySoft.pl
// Gra na własnych telefonach (dodatek): stół i kości na wspólnym ekranie, a karty i decyzje na telefonach.
// Grę prowadzi wspólny ekran. Każde pytanie z ask() trafia na telefon osoby, której dotyczy, a wraz z nim tylko jej karty.
// Bez pokoju gra działa przy jednym urządzeniu i niczego nie wysyła. Połączenie: js/kapi-room.js (kopia modułu, nie zmieniać tutaj).
const Room=(()=>{
  const KR=window.CappyRoom,HASH=location.hash,W=(pl,en)=>LANG==='en'?en:pl;
  const COLORS=['#d1495b','#2a7f9e','#c98a00','#5f8f3a'];
  let host=null,guest=null,many=false,opening=false,queued=false,msg='',pend=null,askN=0,redraw=null;

  /* ---------- wspólne ---------- */
  function opts(){const q=new URLSearchParams(location.search),o={app:'kolaboranci',lang:LANG,nicks:'generated'};
    if(!/^https?:$/.test(location.protocol))o.joinUrl='https://app.cappysoft.pl/KoLaboranci/';
    if(/^\d+$/.test(q.get('broker')||'')){o.brokers=['ws://127.0.0.1:'+q.get('broker')];o.rtc=false}  // testy: tools/room-test.js
    if(q.has('local'))o.local=true;                                                                    // karty jednej przeglądarki, bez internetu
    return o}
  const problem=()=>KR?KR.support():'unsupported';
  const say=x=>{msg=x||'';const e=$('#roomMsg');if(e)e.textContent=msg};
  const err=e=>say(KR?KR.errorText(e,LANG):'CappyRoom');
  const seatOf=p=>p&&/^t\d$/.test(p.team||'')?+p.team[1]:-1;
  const phones=i=>host?host.people.filter(p=>p.online&&!p.pilot&&seatOf(p)===i).length:0;
  const on=()=>!!(host&&G&&G.room);

  /* ---------- karty jako krótkie oznaczenia ---------- */
  const enc=c=>c?[c.uid,c.kind+':'+(c.kind==='el'?c.sym:c.kind==='mod'?MODS.findIndex(m=>m[0]===c.name):c.id||'')]:0;
  function dec(x){if(!Array.isArray(x))return null;const [k,id]=String(x[1]).split(':');let c=null;
    if(k==='el'){const e=ELEMENTS.find(e=>e[0]===id);if(e){const [sym,name,Z,g,thr,eff,shells,fact]=e;c={sym,name,Z,g,thr,eff,shells,fact}}}
    if(k==='eq'){const e=EQUIP.find(e=>e[0]===id);if(e)c={id:e[0],name:e[1],text:e[3],curse:id==='zanieczyszczenie'}}
    if(k==='sp'){const e=SPECIAL.find(e=>e[0]===id);if(e)c={id:e[0],name:e[1],text:e[3]}}
    if(k==='mod'){const e=MODS[id];if(e)c={name:e[0],plus:e[1],minus:e[2]}}
    if(k==='ch')c={name:T(STR.pl.chName,STR.en.chName)};
    return c&&Object.assign({uid:+x[0],kind:k},c)}
  const encS=s=>[enc(s.card),enc(s.equip),s.used?1:0,s.prot||0];
  const decS=x=>({card:dec(x[0]),equip:dec(x[1]),used:!!x[2],prot:+x[3]||0});
  const encR=r=>[r.uid,REACTIONS.findIndex(x=>x[0]===r.name)];
  const decR=x=>{const r=REACTIONS[x[1]];return r&&{uid:+x[0],name:r[0],req:r[1],win:r[2],fail:r[3],pen:r[4],reward:r[5],rtext:r[6],q:r[7],ok:r[8],wrong:r[9],g:r[10],art:r[11]}};
  /** Tekst z sieci: zostaje proste formatowanie, a reszta znaczników i wszystkie atrybuty poza klasą odpadają. */
  function clean(html){const TAGS=['P','B','I','SPAN','DIV','BR','SUB','SUP'],doc=new DOMParser().parseFromString(String(html??''),'text/html');
    const walk=n=>n.nodeType===3?esc(n.data):n.nodeType!==1?'':(k=>TAGS.includes(n.nodeName)?`<${n.nodeName}${/^[\w -]+$/.test(n.className)?` class="${n.className}"`:''}>${k}${n.nodeName==='BR'?'':`</${n.nodeName}>`}`:/^(SCRIPT|STYLE)$/.test(n.nodeName)?'':k)([...n.childNodes].map(walk).join(''));
    return [...doc.body.childNodes].map(walk).join('')}
  const plain=s=>String(s??'').replace(/[<>"&]/g,'');

  /* ---------- okna ---------- */
  function dialog(title,fill){const d=document.createElement('dialog');d.className='room-dlg';d.innerHTML=`<div class="seat-head"><h3>${title}</h3><button class="btn" type="button">${t('close')}</button></div><div class="kr"></div>`;
    document.body.append(d);const ui=fill(d.querySelector('.kr'),d);d.querySelector('.btn').onclick=()=>d.close();d.onclose=()=>{ui.destroy();d.remove()};d.showModal()}
  function showCode(){if(host)dialog(W('Dołącz telefonem','Join with a phone'),(el,d)=>{const a=KR.ui.host(el,host,{lang:LANG}),x=document.createElement('details');
    x.innerHTML=`<summary>${W('Osoby i przydział do laboratoriów','People and their labs')}</summary><p class="label">${W('Nie pokazuj tej listy na wspólnym ekranie.','Do not show this list on the shared screen.')}</p><div class="kr"></div>`;d.append(x);const b=KR.ui.people(x.querySelector('.kr'),host,{lang:LANG});return{destroy(){a.destroy();b.destroy()}}})}
  // gdy w tle gra już komputerowy rywal, telefon zaczyna od czystej strony i sam wraca do pokoju
  function showJoin(){if(problem())return err(problem());dialog(W('Mam kod pokoju','I have a room code'),(el,d)=>KR.ui.join(el,opts(),{lang:LANG,onJoin:r=>{d.close();if(G&&G.busy&&!G.over)location.reload();else useGuest(r)}}))}

  /* ---------- ustawienia ---------- */
  const active=()=>SETTINGS.seats.filter(x=>x.type!=='none');
  const seats=()=>active().map((s,i)=>({s,i})).filter(x=>x.s.type==='human');
  const seatName=({s,i})=>on()&&!G.over?G.players[i].name:s.name.trim()||t('playerN',{n:seats().findIndex(x=>x.i===i)+1});
  function teams(){if(host)host.setTeams(seats().map(x=>({id:'t'+x.i,name:seatName(x),color:COLORS[x.i]})),'auto')}
  function setupHTML(){return `<div class="label">${W('Urządzenia','Devices')}</div><div class="seg"><button class="${many?'':'sel'}" data-room="one">${W('Jedno urządzenie','One device')}</button><button class="${many?'sel':''}" data-room="many">${W('Własne telefony','Own phones')}</button></div>
    ${many?`<p>${W('Tutaj zostaje stół i kości, a karty i decyzje każdy ma u siebie. Jednym laboratorium może grać kilka osób. Pokój potrzebuje internetu.','The table and the dice stay here; everyone has their cards and decisions on their own phone. Several people can run one lab. The room needs the internet.')}</p><div class="opts"><button class="btn" data-room="open">${host?W('Pokaż kod','Show the code')+' · '+host.displayCode:W('Otwórz pokój','Open a room')}</button><span id="roomSeats"></span></div>`:''}<p id="roomMsg" class="label" role="status">${esc(msg)}</p>`}
  function bindSetup(root,draw){redraw=draw;root.querySelectorAll('[data-room]').forEach(b=>b.onclick=()=>{const v=b.dataset.room;if(v==='open')return open();if(v==='join')return showJoin();many=v==='many';draw()});if(host&&(!on()||G.over))teams();count()}
  const ready=()=>!many||!!host&&seats().every(x=>phones(x.i));
  function count(){const e=$('#roomSeats');if(e)e.innerHTML=host?seats().map(x=>`<span class="roomseat"><i style="background:${COLORS[x.i]}"></i>${esc(seatName(x))}: <b>${phones(x.i)}</b></span>`).join(' '):'';const b=$('#goBtn');if(b&&many)b.disabled=!ready()||active().length<2||!seats().length}
  /** Nowa gra w trakcie gry na telefonach kończy bieżącą, bo może zmienić podział na laboratoria. */
  function restart(){if(!on()||G.over)return true;if(!confirm(W('Zakończyć bieżącą grę?','End the current game?')))return false;G.over=true;render();return true}
  function begin(){G.room=many&&!!host;if(G.room){teams();G.handVisible=true}pend=null}

  /* ---------- wspólny ekran ---------- */
  async function open(){if(host)return showCode();if(opening)return;if(problem())return err(problem());opening=true;say(W('Otwieram pokój…','Opening the room…'));
    try{const h=await KR.create(opts());say('');useHost(h);showCode()}catch(e){err(e)}opening=false}
  function useHost(h){host=h;many=true;h.on('people status',()=>{count();if(on()){panel();publish()}});h.on('message',got);h.on('end',ended);
    const s=h.hostData;if(s&&s.p){load(s);render()}else{host.setState({lang:LANG,phase:'lobby'});if($('#goBtn')&&redraw)redraw()}}
  /** Koniec pokoju w trakcie gry: gramy dalej przy tym ekranie, zaczynając od „przekaż urządzenie”. */
  async function ended(){const was=on();host=null;many=false;document.querySelectorAll('.room-dlg').forEach(d=>d.close());if(!was){if($('#goBtn')&&redraw)redraw();return}
    G.room=false;G.handVisible=!G.multi;const p=pend,me=human();pend=null;render();if(G.over)return;const pass=who=>G.multi?ask(t('hsPass',{name:esc(who.name)}),`<p class="label">${t('hsLookAway')}</p>`,[{label:t('hsIamShow',{name:esc(who.name)}),value:1,primary:true}]):1;
    if(p){await pass(me);G.handVisible=true;render();p.res(await ask(p.title,p.html,p.options,p.o))}else if(cur().isHuman&&!G.busy){G.viewer=G.cur;await pass(cur());G.handVisible=true;render()}}

  /** Pytanie do osoby, której ręka jest teraz w grze. */
  function put(title,html,options,o){return new Promise(res=>{pend={id:++askN,seat:G.viewer,title,html,options,o,res};panel();publish()})}
  function answer(i){const p=pend;if(!p||!p.options[i]||p.options[i].disabled)return false;pend=null;panel();publish();p.res(p.options[i].value);return true}
  /** Ktoś stracił połączenie: gra wybiera odpowiedź, która niczego nie zagrywa, a gdy jej nie ma, losową. */
  function decide(){if(!pend)return;const i=pend.options.findIndex(o=>o.value===null||o.value===false);answer(i>=0?i:rnd(pend.options.length))}
  function skip(){if(on()&&!G.busy&&!G.over&&cur().isHuman){G.viewer=G.cur;humanEnd()}}
  function got(m){const d=m.data||{},seat=seatOf(m.person);if(!on()||G.over)return m.reject('closed');
    if(m.type==='answer'){if(!pend||pend.id!==d.id||pend.seat!==seat)return m.reject('closed');if(!Number.isInteger(d.i)||!pend.options[d.i]||pend.options[d.i].disabled)return m.reject('invalid');m.reply(true);answer(d.i);return}
    if(m.type!=='move')return m.reject('invalid');if(seat!==G.cur||G.busy||!cur().isHuman||pend)return m.reject('closed');const p=cur(),X={
      draw:()=>G.ap>=1&&humanDraw,redraw:()=>G.ap>=3&&humanRedraw,end:()=>humanEnd,play:()=>p.hand.some(c=>c.uid===d.v)&&(()=>humanPlay(d.v)),act:()=>Number.isInteger(d.v)&&p.lab[d.v]&&(()=>humanActivate(d.v)),react:()=>G.center.some(r=>r.uid===d.v)&&(()=>humanReact(d.v))};
    const f=Object.hasOwn(X,d.a)&&X[d.a]();if(!f)return m.reject('invalid');m.reply(true);G.viewer=G.cur;f()}

  const who=()=>pend?G.players[pend.seat]:cur();
  function panelHTML(){const p=who(),n=phones(p.idx),info=G.over?t('gameOver'):!p.isHuman?t('waitTurn',{name:esc(p.name)}):!n?W('Brak połączonego telefonu. Pokaż kod albo zdecyduj za tę osobę.','No phone connected. Show the code or decide for this person.'):pend?W('Decyduje na telefonie.','Deciding on the phone.'):G.busy?t('playing'):W('Wybiera ruch na telefonie.','Choosing a move on the phone.');
    return `<div class="me-head"><div><h2>${G.over?t('gameOver'):esc(p.name)}</h2><p class="status">${info}</p></div><div class="prow"><span class="label">${t('actions')}</span><span class="ap">${[0,1,2].map(i=>`<i class="${i<G.ap?'on':''}"></i>`).join('')}</span></div></div>
    <div class="actions"><button class="btn" id="roomCode">${W('Kod pokoju','Room code')} · ${host.displayCode}</button>${G.over||!p.isHuman?'':pend?`<button class="btn" id="roomDecide">${W('Zdecyduj za tę osobę','Decide for this person')}</button>`:G.busy?'':`<button class="btn" id="roomSkip">${t('btnEnd')}</button>`}</div>`}
  function panel(){if(!on())return;const e=$('#me');e.className='panel me active';e.innerHTML=panelHTML();$('#roomCode').onclick=showCode;const a=$('#roomDecide'),b=$('#roomSkip');if(a)a.onclick=decide;if(b)b.onclick=skip}

  function publish(){if(!host||queued)return;queued=true;queueMicrotask(()=>{queued=false;if(host)send()})}
  const pub=()=>({cur:G.cur,ap:G.ap,turn:G.turn,busy:G.busy,over:G.over,needG:G.needG,needR:G.needR,freeEq:G.freeEq,center:G.center.map(encR),n:[G.deck.length,G.discard.length,G.rdeck.length],
    p:G.players.map(p=>({n:p.name,l:LEADERS.indexOf(p.leader),h:p.isHuman?1:0,k:p.hand.length,lab:p.lab.map(encS),d:p.done.map(encR)}))});
  function send(){if(!on()){host.setHostData(null);return host.setState({lang:LANG,phase:'lobby'})}
    const L=$('#log');host.setState(Object.assign({lang:LANG,phase:'play',gid:G.gid,dice:G.dice||null,roll:$('#rollinfo').innerHTML,log:[...L.children].slice(-30).map(e=>[e.className,e.innerHTML])},pub()));
    for(const q of host.people){const p=G.players[seatOf(q)];if(!p)continue;const a=pend&&pend.seat===p.idx?{id:pend.id,title:pend.title,html:pend.html,cards:!!(pend.o&&pend.o.cards),opts:pend.options.map(o=>o.card&&o.value.slot?{s:encS(o.value.slot),o:o.value.owner.idx}:o.card?{c:enc(o.value)}:{l:o.label,cls:o.cls||'',p:o.primary?1:0,x:o.disabled?1:0})}:null;
      host.setData(q.id,{gid:G.gid,seat:p.idx,hand:p.hand.map(enc),ask:a})}
    // spokojna chwila: zapis, od którego gra ruszy po odświeżeniu wspólnego ekranu
    if(!G.busy&&!pend&&!G.over&&cur().isHuman)host.setHostData(Object.assign(pub(),{gid:G.gid,hands:G.players.map(p=>p.hand.map(enc)),names:G.players.map(p=>p.auto),deck:G.deck.map(enc),discard:G.discard.map(enc),rdeck:G.rdeck.map(encR),log:[...L.children].slice(-30).map(e=>[e.className,e.innerHTML])}));
    if(G.over)host.setHostData(null)}
  const players=(s,f)=>s.p.map((p,i)=>Object.assign({idx:i,name:plain(p.n),auto:null,isHuman:!!p.h,leader:LEADERS[p.l]||LEADERS[0],lab:p.lab.map(decS).filter(x=>x.card),done:p.d.map(decR).filter(Boolean)},f(p,i)));
  const logs=a=>{$('#log').innerHTML='';(a||[]).forEach(([c,h])=>log(clean(h),/^\w*$/.test(c)?c:''))};
  function load(s){$('#modalRoot').innerHTML='';G={room:true,gid:s.gid,multi:true,handVisible:true,viewer:s.cur,cur:s.cur,ap:s.ap,turn:s.turn,busy:false,over:false,needG:s.needG,needR:s.needR,freeEq:s.freeEq,logs:[],deck:s.deck.map(dec),discard:s.discard.map(dec),center:s.center.map(decR),rdeck:s.rdeck.map(decR),players:players(s,(p,i)=>({hand:s.hands[i].map(dec),auto:s.names[i]}))};
    // miejsca przy stole jak w zapisanej grze, żeby telefony zostały przy swoich laboratoriach
    SETTINGS.short=G.needR===2;SETTINGS.seats.forEach((x,i)=>{const p=G.players[i];Object.assign(x,p?{type:p.isHuman?'human':'bot',name:p.isHuman&&!p.auto?p.name:'',leader:p.leader.id}:{type:'none'})});
    G.multi=G.players.filter(p=>p.isHuman).length>1;UID=Math.max(UID,...[G.deck,G.discard,G.center,G.rdeck,...G.players.flatMap(p=>[p.hand,p.lab.flatMap(x=>[x.card,x.equip].filter(Boolean)),p.done])].flat().map(c=>c.uid));logs(s.log)}

  /* ---------- telefon ---------- */
  let shown=0,busy=false,mine=false,tab='hand';
  /** Na wąskim ekranie widać jedną część stołu naraz, a przełącza się je na dole. Układ: koniec css/style.css. */
  function phoneTabs(){let e=$('#phoneTabs');if(!e){e=document.createElement('nav');e.id='phoneTabs';document.body.append(e)}
    const me=G.players[G.viewer],can=!!document.querySelector('[data-react]:not(:disabled)'),X=[['hand',W('Ręka','Hand'),me.hand.length],['lab',W('Laboratorium','Lab'),me.lab.length],['react',W('Reakcje','Reactions'),can?'!':''],['table',W('Stół','Table'),'']];
    e.setAttribute('aria-label',W('Części stołu','Parts of the table'));e.innerHTML=X.map(([k,l,n])=>`<button type="button" data-tab="${k}" aria-pressed="${k===tab}">${l}${n===''?'':` <b${n==='!'?` class="new" title="${W('Możesz przeprowadzić reakcję','You can run a reaction')}"`:''}>${n}</b>`}</button>`).join('');
    e.querySelectorAll('button').forEach(b=>b.onclick=()=>{setTab(b.dataset.tab);scrollTo(0,0)});document.body.dataset.tab=tab}
  function setTab(k){tab=k;document.body.dataset.tab=k;document.querySelectorAll('#phoneTabs button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===k))}
  function useGuest(r){guest=r;document.body.classList.add('is-guest');$('#modalRoot').innerHTML='';G=null;$('#log').innerHTML='';
    const b=$('#newBtn');b.removeAttribute('data-i18n');b.classList.remove('primary');b.onclick=leave;
    // zwykłe kliknięcia zamieniają się w prośby do wspólnego ekranu
    humanPlay=v=>move('play',v);humanActivate=v=>move('act',v);humanReact=v=>move('react',v);humanDraw=()=>move('draw');humanRedraw=()=>move('redraw');humanEnd=()=>move('end');
    r.on('state data status end',compose);compose()}
  function post(type,data){if(busy)return;busy=true;document.body.classList.add('is-busy');const done=()=>{busy=false;document.body.classList.remove('is-busy')};return guest.send(type,data).then(done,()=>{done();compose()})}
  const move=(a,v)=>post('move',{a,v});
  function compose(){const s=guest.state||{},d=guest.data||{};if((s.lang==='pl'||s.lang==='en')&&s.lang!==LANG){LANG=s.lang;document.documentElement.lang=LANG;applyStatic()}$('#newBtn').textContent=W('Wyjdź z pokoju','Leave the room');
    const over=['ended','kicked','left','replaced'].includes(guest.status);if(over||s.phase!=='play'||d.gid!==s.gid){G=null;mine=false;shown=0;$('#modalRoot').innerHTML='';return waiting(over)}
    $('#roomWait')?.remove();document.querySelector('.layout').hidden=false;
    G={phone:true,players:players(s,(p,i)=>({hand:i===d.seat?d.hand.map(dec).filter(Boolean):Array(+p.k||0).fill(0)})),viewer:d.seat,multi:true,handVisible:true,cur:+s.cur,ap:+s.ap,turn:+s.turn,busy:!!s.busy,over:!!s.over,needG:+s.needG,needR:+s.needR,freeEq:!!s.freeEq,center:s.center.map(decR).filter(Boolean),deck:Array(+s.n[0]||0),discard:Array(+s.n[1]||0),rdeck:Array(+s.n[2]||0)};
    if(!G.players[G.viewer])return;render();logs(s.log);$('#rollinfo').innerHTML=clean(s.roll);if(Array.isArray(s.dice))s.dice.forEach((n,i)=>{if(PIPS[n])$('#d'+(i+1)).innerHTML=dieHTML(n)});
    if(G.over&&s.log.length)$('#me .status').innerHTML=clean(s.log[s.log.length-1][1]);
    const my=G.cur===G.viewer&&!G.over;document.body.classList.toggle('my-turn',my);if(my&&!mine)tab='hand';phoneTabs();
    const last=s.log.length&&!G.over?clean(s.log[s.log.length-1][1]):'';if(last)$('#me .status').insertAdjacentHTML('beforeend',`<span class="last">${last}</span>`);
    if(my&&!mine||d.ask&&d.ask.id!==shown)try{navigator.vibrate&&navigator.vibrate(100)}catch(e){}mine=my;question(d.ask)}
  function question(a){if(!a){if(shown){shown=0;$('#modalRoot').innerHTML=''}return}if(a.id===shown)return;shown=a.id;
    const o=a.opts.map((x,i)=>{if(x.c||x.s){const sl=x.s&&decS(x.s),c=x.c?dec(x.c):sl.card;if(c)return{label:(sl?`<div style="padding:6px">${x.o===G.viewer?t('yours'):esc(G.players[x.o]?.name||'')}</div>`:'')+cardHTML(c,{noBtn:true,slot:sl||undefined}),value:i,card:true}}return{label:clean(x.l),value:i,primary:!!x.p,disabled:!!x.x,cls:/^[\w -]+$/.test(x.cls||'')?x.cls:undefined}});
    askLocal(clean(a.title),clean(a.html),o,{cards:!!a.cards}).then(i=>post('answer',{id:a.id,i}))}
  function waiting(over){$('#phoneTabs')?.remove();document.body.classList.remove('my-turn');document.querySelector('.layout').hidden=true;let e=$('#roomWait');if(!e){e=document.createElement('section');e.id='roomWait';e.className='panel';document.querySelector('.layout').before(e)}
    e.innerHTML=`<h2>${over?(guest.status==='replaced'?esc(KR.errorText('replaced',LANG)):W('Pokój jest zamknięty','The room is closed')):W('Jesteś w pokoju','You are in the room')}</h2>${over?'':`<p>${W('Gra zacznie się, gdy uruchomi ją osoba prowadząca. Na tym telefonie zobaczysz swoje karty. Nie pokazuj ich rywalom.','The game starts when the host is ready. This phone will show your cards. Do not show them to rivals.')}</p>`}`}
  function leave(){try{guest.leave()}catch(e){}history.replaceState(null,'',location.pathname+location.search);location.reload()}

  async function boot(){if(problem())return;
    try{const h=await KR.resumeHost(opts());if(h)return useHost(h);const g=await KR.resumeJoin(opts());if(g)return useGuest(g)}catch(e){err(e)}
    if(KR.parseJoin(HASH)){history.replaceState(null,'',location.pathname+location.search+HASH);showJoin()}}
  return{boot,on,put,publish,panel,setupHTML,bindSetup,restart,ready,begin,clean,get many(){return many},get host(){return host},get guest(){return guest},get pend(){return pend}}})();
