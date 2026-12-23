/* =========================================================
   設定画面（管理者だけ）
   ・変えるとこの画面でだけ試せる（下書き）。「保存して全員に反映」で Firestore に保存する
   ・ログインと保存は js/cloud.js、項目の一覧と範囲は js/settings-def.js
   ========================================================= */
/* ---------- 下書き ---------- */
let EDITS = {};                 // キー → 値。DEL ＝ 保存した値を消して、アプリの値（settings.js・初期値）に戻す
const DEL = Symbol('del');
let ADM_MSG = '', ADM_BUSY = false, _admT = null;
const dirtyN = () => Object.keys(EDITS).length;
const same = (a, b) => JSON.stringify(a)===JSON.stringify(b);
function mergedValues(){
  const v = {...Cloud.values};
  for(const k in EDITS){ if(EDITS[k]===DEL) delete v[k]; else v[k] = EDITS[k] }
  return v;
}
// アプリの値（保存した値をかぶせる前）
function appValue(key){
  const v = codeValue(key); if(v!==undefined) return v;
  if(key==='over') return {};
  if(key.startsWith('ev.')){ const [,name,fl] = _segs(key); return evDefault(EVENTS.find(e=>e.name===name))[fl] }
  return structuredClone(_get(SIM_DEFAULTS, key));
}
const nowValue = key => setValue(key) ?? appValue(key);
function applyDraft(){ setShared(mergedValues()); reconfigure() }
function edit(key, v){
  const saved = Object.hasOwn(Cloud.values, key);
  if(same(v, appValue(key))){ if(saved) EDITS[key] = DEL; else delete EDITS[key] }
  else if(saved && same(v, Cloud.values[key])) delete EDITS[key];
  else EDITS[key] = v;
  ADM_MSG = ''; applyDraft(); renderBar();
  clearTimeout(_admT); _admT = setTimeout(runNow, 150);
}
function discard(){ EDITS = {}; applyDraft(); clearTimeout(_admT); runNow() }

/* ---------- cloud.js からの知らせ ---------- */
function onSharedChange(){ applyDraft(); if(RES) runNow(); renderAdmin(true) }
function onCloudChange(){
  // ログアウト・別のアカウントになったら、保存していない変更は捨てる
  if(Cloud.state!=='admin' && Cloud.state!=='checking' && dirtyN()) discard();
  if(Cloud.state!=='admin'){ ADMINS = null; INV = {mail:'', name:''}; INV_MSG = '' } else if(!ADMINS) loadAdmins();
  $('#admTab').hidden = Cloud.state!=='admin';
  $('#admLink').hidden = Cloud.state==='off' || Cloud.state==='admin';
  renderAdmin(true);
}

/* ---------- 管理者の一覧と追加 ---------- */
// 設定値の下書きとは別で、押すとすぐに保存される
let ADMINS = null, INV = {mail:'', name:''}, INV_MSG = '', INV_BUSY = false;   // ADMINS：null（読み込み中）・配列・'error'
const RULES_OLD = '権限がありません。Firebase のルールが古い場合は、firebase/firestore.rules の中身に置き換えてください';
async function loadAdmins(){
  try{ const a = await cloud.admins(); if(Cloud.state!=='admin') return; ADMINS = a }
  catch(e){ if(Cloud.state!=='admin') return; ADMINS = 'error'; INV_MSG = e.code==='permission-denied' ? RULES_OLD : '管理者の一覧を読めませんでした。通信の状態を確かめてください' }
  renderAdmin(true);
}
function adminsBody(){
  const list = Array.isArray(ADMINS) ? ADMINS.map(x=>{ const me = x.email===Cloud.email;
    return `<div class="f adm"><span><b>${esc(x.name || x.email)}</b>${me?'（自分）':''}${x.name?`<small class="muted">${esc(x.email)}</small>`:''}</span>
      ${x.addedBy && !me ? `<button class="btn sq" data-adm="admDel" data-m="${esc(x.email)}" aria-label="${esc(x.name || x.email)}を管理者から外す" ${INV_BUSY?'disabled':''}>外す</button>` : ''}</div>` }).join('')
    : ADMINS===null ? aNote('読み込んでいます…') : '';
  return aNote('管理者は、設定の変更と管理者の追加ができます。')+list
    +`<div class="f"><label for="invMail">メールアドレス</label><input type="email" id="invMail" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="Google アカウント" value="${esc(INV.mail)}"></div>
    <div class="f"><label for="invName">名前</label><input type="text" id="invName" autocomplete="off" maxlength="40" value="${esc(INV.name)}"></div>
    <div class="bar2"><button class="btn pri" data-adm="admAdd" ${INV_BUSY?'disabled':''}>管理者に追加</button></div>
    <p class="note" role="status">${esc(INV_MSG)}</p>`;
}
async function inviteAdmin(){
  const mail = INV.mail.trim().toLowerCase(), name = INV.name.trim();
  const say = t => { INV_MSG = t; renderAdmin(true) };
  if(!/^[^@\/\s]+@[^@\/\s]+\.[^@\/\s]+$/.test(mail)) return say('メールアドレスを確かめてください');
  if(Array.isArray(ADMINS) && ADMINS.some(x=>x.email===mail)) return say('この人はもう管理者です');
  if(!confirm(`${name ? name+'（'+mail+'）' : mail} を管理者にしますか？\n設定の変更と、ほかの管理者の追加ができるようになります。`)) return;
  await adminOp(()=>cloud.addAdmin(mail, name), ()=>{ INV = {mail:'', name:''}; return `${name || mail} を追加しました。メールは届かないので、このアプリの「管理者ログイン」から入れることを本人に伝えてください` }, '追加');
}
async function dropAdmin(mail){
  const x = Array.isArray(ADMINS) && ADMINS.find(x=>x.email===mail); if(!x) return;
  if(!confirm(`${x.name ? x.name+'（'+mail+'）' : mail} を管理者から外しますか？`)) return;
  await adminOp(()=>cloud.removeAdmin(mail), ()=>`${x.name || mail} を管理者から外しました`, '取り消し');
}
async function adminOp(run, done, what){
  INV_BUSY = true; INV_MSG = '保存しています…'; renderAdmin(true);
  let ok = false;
  try{ await run(); ok = true; INV_MSG = done() }
  catch(e){ INV_MSG = e.code==='permission-denied' ? `${what}できませんでした。${RULES_OLD}` : `${what}できませんでした。通信の状態を確かめてください` }
  INV_BUSY = false;
  if(ok) await loadAdmins(); else renderAdmin(true);
}

/* ---------- 値の見せ方 ---------- */
function labelOf(key){
  const s = defOf(key), id = _segs(key)[1];
  const who = key.startsWith('stops.') ? STOPS[id].name : key.startsWith('cap.') ? AREAS[id].name : key.startsWith('ev.') ? id : s.card;
  return `${who}：${s.label}`;
}
function showVal(key, v){
  const s = defOf(key);
  if(key==='route') return v.map(a=>STOPS[a].name).join('→');
  if(key==='dayMult' || key==='over') return `${Object.keys(v).length}日分`;
  if(key==='rain.area' || key==='pool.spill') return AREAS[v].name;
  if(s.time) return fmt(v);
  return (s.pct ? Math.round(v*100) : v)+(s.unit || '');
}
function savedValue(key){ return Object.hasOwn(Cloud.values, key) && settingOk(key, Cloud.values[key]) ? Cloud.values[key] : appValue(key) }

/* ---------- 部品 ---------- */
const aInp = key => { const s = defOf(key), v = nowValue(key), p = s.pct ? 100 : 1, r = x => Math.round(x*p*100)/100;
  return `<input type="number" inputmode="decimal" data-set="${esc(key)}" value="${r(v)}" min="${r(s.min)}" max="${r(s.max)}" step="any" aria-label="${esc(labelOf(key))}">` };
const aFld = (key, label) => `<div class="f"><span>${label || esc(defOf(key).label)}</span><span class="u">${aInp(key)} ${defOf(key).unit || ''}</span></div>`;
const aSel = key => `<div class="f"><span>${esc(defOf(key).label)}</span><select data-set="${key}" aria-label="${esc(defOf(key).label)}">${ZONES.filter(a=>a!=='S').map(a=>
  `<option value="${a}" ${nowValue(key)===a?'selected':''}>${esc(AREAS[a].name)}</option>`).join('')}</select></div>`;
const aCard = (id, title, body) => `<details class="card" data-card="${id}"><summary>${title}</summary><div class="body">${body}</div></details>`;
const aNote = t => `<p class="note">${t}</p>`;

function routeBody(){
  const r = SIMC.route, all = STOP_LIST.filter(a=>a!=='R'), out = all.filter(a=>!r.includes(a));
  const nm = a => `${ab(STOPS[a].z)}${esc(STOPS[a].name)}${a==='S'?' <small class="muted">ショー以外の時間</small>':''}`;
  const btn = (op, a, t, aria, dis) => `<button class="btn sq" data-route="${op}" data-a="${a}" aria-label="${esc(aria)}" ${dis?'disabled':''}>${t}</button>`;
  const nums = a => `<div class="g">${['dwell','visit','flow'].filter(f=>a!=='R' || f!=='visit').map(f=>{ const k = `stops.${a}.${f}`;
    return `<label>${defOf(k).label}<span>${aInp(k)} ${defOf(k).unit}</span></label>` }).join('')}</div>`;
  return aNote('入館者はこの順に回ります（「立ち寄る」の割合で飛ばす人もいます）。')
    +`<ol class="route">${r.map((a,i)=>`<li class="ar"><div class="rh"><span class="no num">${i+1}</span><span class="nm">${nm(a)}</span><span class="ops">
      ${btn('up',a,'▲',`${STOPS[a].name}を1つ前へ`,i===0)}${btn('down',a,'▼',`${STOPS[a].name}を1つ後へ`,i===r.length-1)}${btn('del',a,'外す',`${STOPS[a].name}を順路から外す`,r.length<=1)}</span></div>${nums(a)}</li>`).join('')}</ol>`
    +(out.length ? aNote('順路に入っていない立ち寄り先')+out.map(a=>`<div class="ar"><div class="rh"><span class="nm">${nm(a)}</span><span class="ops">${btn('add',a,'追加',`${STOPS[a].name}を順路に追加`)}</span></div></div>`).join('') : '')
    +`<div class="ar"><div class="rh"><span class="nm">${nm('R')}</span><small class="muted">順路とは別に、昼食の時刻に寄る</small></div>${nums('R')}</div>`;
}
function routeOp(op, a){
  const r = SIMC.route.slice(), i = r.indexOf(a);
  if(op==='up' && i>0) [r[i-1], r[i]] = [r[i], r[i-1]];
  else if(op==='down' && i>=0 && i<r.length-1) [r[i+1], r[i]] = [r[i], r[i+1]];
  else if(op==='del' && i>=0 && r.length>1) r.splice(i, 1);
  else if(op==='add' && i<0) r.splice(r.at(-1)==='L' ? r.length-1 : r.length, 0, a);   // 最後がショップなら、その手前に入れる
  else return;
  edit('route', r); renderAdmin(true);
}

/* ---------- 画面 ---------- */
function gate(){
  const s = Cloud.state, err = Cloud.error ? `<p class="bad">${esc(Cloud.error)}</p>` : '';
  const out = '<button class="btn" data-adm="logout">ログアウト</button>';
  const body = s==='off' ? '<p>Firebase がまだ設定されていません。手順は firebase/SETUP.txt にあります。</p>'
    : s==='loading' || s==='checking' ? '<p>確認しています…</p>'
    : s==='error' ? `${err}<div class="bar2"><button class="btn pri" data-adm="retry">もう一度</button></div>`
    : s==='denied' ? `<p><b>${esc(Cloud.email)}</b> は管理者として登録されていません。</p><div class="bar2"><button class="btn pri" data-adm="login">別のアカウントでログイン</button>${out}</div>${err}`
    : `<p>設定を変えられるのは管理者だけです。人の流れ・混雑予想・メモは、ログインしなくても使えます。</p><div class="bar2"><button class="btn pri" data-adm="login">Google でログイン</button></div>${err}`;
  return `<h2>設定</h2><div class="card gate">${body}</div>`;
}
function renderBar(){
  const b = $('#admBar'), n = dirtyN(), g = $('#admBadge');
  g.hidden = !n; g.textContent = n;
  if(!b) return;
  b.innerHTML = `<span role="status">${ADM_MSG ? esc(ADM_MSG) : n ? `変更 ${n}件（まだ自分の画面だけ）` : '変更はありません'}</span>
    <button class="btn" data-adm="discard" ${n && !ADM_BUSY?'':'disabled'}>取り消す</button><button class="btn pri" data-adm="save" ${n && !ADM_BUSY?'':'disabled'}>保存して全員に反映</button>`;
}
let _admKey = '';
function renderAdmin(force){
  if(VIEW!=='settings' || !RES) return renderBar();
  // 数字を直すたびに描き直すと入力の途中で消えるので、日付・状態・並びが変わったときだけ描く
  const key = [Cloud.state, DATE, KUBUN].join('|'); if(!force && key===_admKey) return renderBar();
  _admKey = key;
  const v = $('#v-settings');
  if(Cloud.state!=='admin'){ v.innerHTML = gate(); return renderBar() }
  const open = new Set([...v.querySelectorAll('details[open]')].map(d=>d.dataset.card));
  const evs = []; for(const e of simEvents()){ const g = evs.find(x=>x.name===e.name); if(g) g.times.push(e.st); else evs.push({name:e.name, area:e.area, times:[e.st]}) }
  const dm = nowValue('dayMult'), d0 = dm[DATE];
  v.innerHTML = `<h2>設定<small>${esc(Cloud.email)} <button class="lnk" data-adm="logout">ログアウト</button></small></h2>
    <div class="card admbar" id="admBar"></div>`
    +aCard('base', '基本', aFld('mult')+aFld('seed'))
    +aCard('day', '来館が増える・減る日', aNote('福岡マラソンのように来館が大きく変わる日の倍率です。日付は画面の上で選びます。')
      +`<div class="f"><span>${dateLabel(DATE)} の倍率</span><span class="u"><input type="number" inputmode="decimal" id="dmMult" min="0.1" max="3" step="any" value="${d0?.mult ?? 1}"> 倍</span></div>
      <div class="f"><label for="dmNote">理由</label><input type="text" id="dmNote" maxlength="40" value="${esc(d0?.note || '')}"></div>`
      +Object.entries(dm).sort(([a],[b])=>a.localeCompare(b)).map(([d,o])=>`<div class="f"><span>${d.slice(0,4)}年 ${dateLabel(d)}　×${o.mult}　${esc(o.note || '')}</span>
        <button class="btn sq" data-adm="dmDel" data-d="${d}" aria-label="${dateLabel(d)}の倍率を消す">消す</button></div>`).join(''))
    +aCard('walk', '通路を歩く', aFld('walk.speed')+aFld('walk.jam'))
    +aCard('rain', '雨の日', aSel('rain.area')+['visit','cap','width','dwell'].map(k=>aFld('rain.'+k)).join(''))
    +aCard('pool', 'ショープール', ['seats','open','admit','front'].map(k=>aFld('pool.'+k)).join('')+aSel('pool.spill')+aFld('pool.release'))
    +aCard('ev', 'この日のショー・イベント', aNote('参加率＝館内にいる人のうち向かう割合。向かい始め＝開始の何分前に動き出すか。同じ名前のイベントは、ほかの日にも効きます。')
      +(evs.map(g=>`<div class="ar"><div class="nm">${ab(STOPS[g.area].z)}${esc(g.name)} <small class="muted num">${g.times.map(fmt).join('・')}</small></div>
        <div class="g"><label>参加率<span>${aInp(`ev.${g.name}.rate`)} %</span></label><label>向かい始め<span>${aInp(`ev.${g.name}.lead`)} 分前</span></label></div></div>`).join('') || aNote('この日のイベントはありません')))
    +aCard('meal', '昼食（レストラン）', aFld('meal.share', 'レストランに寄る人（休日）')+aFld('meal.shareWd', 'レストランに寄る人（平日）')+`<div class="f"><span>${defOf('meal.at').label}</span><input type="time" data-set="meal.at" min="09:00" max="20:00" value="${fmt(nowValue('meal.at')).padStart(5,'0')}"></div>`+aFld('meal.spread'))
    +aCard('route', '順路と立ち寄り先', routeBody())
    +aCard('cap', 'エリアの目安人数', aNote('目安の60%からやや混雑、90%から混雑と判定します。')+ZONES.filter(z=>z!=='S').map(z=>aFld('cap.'+z, ab(z)+esc(AREAS[z].name))).join(''))
    +aCard('over', '10分毎の入館者', aNote(`${dateLabel(DATE)} の推計を書き換えます（倍率をかける前の人数）。空にすると推計に戻ります。`)
      +`<table class="tm10"><thead><tr><th>時刻</th><th>推計</th><th>使う値</th></tr></thead><tbody>${tenMin().map(s=>`<tr><td class="num">${fmt(s.t)}</td><td class="num muted">${s.base}</td>
        <td><input type="number" inputmode="numeric" min="0" max="5000" data-slot="${s.t}" data-base="${s.base}" value="${s.n}" aria-label="${fmt(s.t)}の入館者"></td></tr>`).join('')}</tbody></table>`)
    +aCard('admins', '管理者', adminsBody())
    +`<div class="bar2"><button class="btn" data-adm="reset">すべてアプリの値に戻す</button></div>`;
  v.querySelectorAll('details').forEach(d=>{ d.open = open.has(d.dataset.card) });
  renderBar();
}

/* ---------- 操作 ---------- */
async function saveDraft(){
  const list = Object.keys(EDITS), v = mergedValues();
  const lines = list.slice(0,12).map(k=>`・${labelOf(k)}　${showVal(k, savedValue(k))} → ${showVal(k, nowValue(k))}`);
  if(list.length>12) lines.push(`ほか ${list.length-12}件`);
  if(!confirm(`保存して、全員の画面に反映しますか？\n\n${lines.join('\n')}`)) return;
  ADM_BUSY = true; ADM_MSG = '保存しています…'; renderBar(); $('#v-settings').inert = true;
  try{ const mine = EDITS; EDITS = {};
    try{ await cloud.save(v) }catch(e){ EDITS = mine; throw e }
    ADM_MSG = '保存しました。ほかの人の画面には、開き直すと反映されます' }
  catch(e){
    if(e.code==='conflict'){ await cloud.pull().catch(()=>{}); ADM_MSG = 'ほかの管理者が先に保存していました。新しい値に自分の変更を重ねたので、確かめてからもう一度保存してください' }
    else ADM_MSG = e.code==='permission-denied' ? '保存できませんでした。管理者の権限がありません' : '保存できませんでした。通信の状態を確かめてください';
    applyDraft();
  }
  ADM_BUSY = false; $('#v-settings').inert = false; renderAdmin(true);
}
document.addEventListener('click', e=>{
  const b = e.target.closest('button'); if(!b) return;
  if(b.dataset.route) return routeOp(b.dataset.route, b.dataset.a);
  const act = b.dataset.adm; if(!act) return;
  if(act==='login') cloud.login();
  if(act==='retry') cloud.start();
  if(act==='logout' && (!dirtyN() || confirm('保存していない変更は消えます。ログアウトしますか？'))) cloud.logout();
  if(act==='save') saveDraft();
  if(act==='admAdd') inviteAdmin();
  if(act==='admDel') dropAdmin(b.dataset.m);
  if(act==='discard'){ ADM_MSG = ''; discard(); renderAdmin(true) }
  if(act==='reset'){ EDITS = Object.fromEntries(Object.keys(Cloud.values).map(k=>[k, DEL])); ADM_MSG = ''; applyDraft(); runNow(); renderAdmin(true) }
  if(act==='dmDel'){ const o = nowValue('dayMult'); delete o[b.dataset.d]; edit('dayMult', o); renderAdmin(true) }
});
document.addEventListener('input', e=>{ if(e.target.id==='invMail') INV.mail = e.target.value; if(e.target.id==='invName') INV.name = e.target.value });
document.addEventListener('change', e=>{
  const el = e.target, key = el.dataset.set;
  if(!key && !el.dataset.slot && el.id!=='dmMult' && el.id!=='dmNote') return;
  if(Cloud.state!=='admin') return;
  // 範囲の外・空欄は使わず、元の値に戻す
  const bad = () => { ADM_MSG = el.type==='number' ? `${el.min}〜${el.max} の数字を入れてください` : '使えない値です'; renderAdmin(true) };
  if(key){
    const s = defOf(key); let v = el.value;
    if(el.type==='time'){ const [h,m] = v.split(':').map(Number); v = h*60+m }
    else if(el.type==='number') v = v==='' ? NaN : s.pct ? Math.round(+v*100)/10000 : +v;
    return settingOk(key, v) ? edit(key, v) : bad();
  }
  if(el.dataset.slot){
    const o = nowValue('over'), day = {...o[DATE]}, v = +el.value;
    if(el.value==='' || v===+el.dataset.base) delete day[el.dataset.slot]; else day[el.dataset.slot] = v;
    if(Object.keys(day).length) o[DATE] = day; else delete o[DATE];
    if(!settingOk('over', o)) return bad();
    edit('over', o); if(el.value==='') el.value = el.dataset.base; return;
  }
  const o = nowValue('dayMult'), mult = $('#dmMult').value==='' ? NaN : +$('#dmMult').value, note = $('#dmNote').value.trim();
  if(mult===1 && !note) delete o[DATE]; else o[DATE] = {mult, note};
  if(!settingOk('dayMult', o)) return bad();
  edit('dayMult', o); renderAdmin(true);
});
window.addEventListener('beforeunload', e=>{ if(dirtyN()) e.preventDefault() });
document.addEventListener('DOMContentLoaded', ()=>cloud.start());
