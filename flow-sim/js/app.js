/* =========================================================
   画面：人の流れ（マップ）・混雑予想・メモ（設定の画面は js/admin.js）
   計算は js/sim.js。ここは表示と操作だけ
   ========================================================= */

/* ---------- メモの保存 ---------- */
const MEMO_KEY = 'flow-sim-memos';
let MEMOS = (()=>{ try{ return JSON.parse(localStorage.getItem(MEMO_KEY)) || [] }catch(e){ return [] } })();
for(const x of MEMOS) if(OLD_AREA[x.area]) x.area = OLD_AREA[x.area];   // 前の版のエリア名
MEMOS = MEMOS.filter(x=>AREAS[x.area]);
const memoSave = () => { try{ localStorage.setItem(MEMO_KEY, JSON.stringify(MEMOS)) }catch(e){} };

/* ---------- 状態 ---------- */
let RES = null, BASE = null, TF = ST, PLAY = false, SPEED = 5, FLOOR = '3F', LASTM = -1, WARN = [], VIEW = 'flow', SEL = null;
let MEMO_FILTER = 'day', WARN_FILTER = 'all';
let SHEET_PH = [], SHEET_PH_DEL = [];   // シートで編集中の写真 {id, url, blob（まだ保存していない写真だけ）}・外した保存済みの写真の id
const SPEEDS = [2, 5, 10, 20];
const CV = {};       // フロア → {box, glow, dots}
let OFF = null;
const curM = () => RES ? Math.max(0, Math.min(RES.M-1, Math.floor(TF-RES.T0))) : 0;
const ab = a => `<span class="ab" style="background:${AREAS[a].c}">${AREAS[a].n}</span>`;
const isCorr = a => !!CORR[a];
const denTx = (k, m) => `${corrDen(RES,m,k).toFixed(1)}人/㎡`;
const esc = s => String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wxLabel = w => w==='rain' ? '雨' : '晴れ';

/* ---------- 点の置き場所 ---------- */
// ショープールの待ち列は 3F の入口から九州の近海へのびる線の上に並べる（画像のピクセル位置）
const QLINE = [[175,152],[212,128],[250,104],[300,88],[360,82],[420,94],[470,118],[515,142]];
const QSEG = []; let QLEN = 0;
for(let j=1;j<QLINE.length;j++){ const [x0,y0] = QLINE[j-1], [x1,y1] = QLINE[j], l = Math.hypot(x1-x0, y1-y0);
  QSEG.push({x0, y0, dx:(x1-x0)/l, dy:(y1-y0)/l, a:QLEN, l}); QLEN += l }
const segDist = (x, y, [ax,ay], [bx,by]) => { const dx = bx-ax, dy = by-ay, l = dx*dx+dy*dy || 1,
  t = Math.max(0, Math.min(1, ((x-ax)*dx+(y-ay)*dy)/l)); return Math.hypot(x-ax-dx*t, y-ay-dy*t) };
const hash = x => { x = Math.imul(x^x>>>16, 0x45d9f3b); x = Math.imul(x^x>>>16, 0x45d9f3b); return (x^x>>>16)>>>0 };
function buildOffsets(N){
  OFF = new Float32Array(N*2);
  for(let i=0;i<N;i++){ const h = hash(i+1), a = (h&1023)/1024*Math.PI*2, r = Math.sqrt(((h>>>10)&1023)/1024);
    OFF[2*i] = Math.cos(a)*r; OFF[2*i+1] = Math.sin(a)*r }
}
/* ---------- 計算し直す ---------- */
function runNow(){
  RES = simulate(); buildOffsets(RES.N); WARN = simWarnings(RES);
  TF = Math.max(OPEN, Math.min(CLOSE-1, TF)); LASTM = -1;
  renderTop(); renderSpark(); renderBadges(); renderView(); draw(true);
}
function goDay(s){ if(!s) return; setDay(s); simSave(); runNow() }

/* ---------- 上部 ---------- */
function renderTop(){
  const d = getDay();
  $('#top').innerHTML = `
    <div class="row">
      <button class="ib" data-act="prev" aria-label="前日">‹</button>
      <label class="date num">${DATE.slice(0,4)}年 ${dateLabel(DATE)}<input type="date" id="dateIn" value="${DATE}" aria-label="日付"></label>
      <button class="ib" data-act="next" aria-label="翌日">›</button>
    </div>
    <div class="row">
      <span class="tag ${d.kind==='実績'?'real':'fc'}">${d.kind}</span><span class="tag">${DAY_TYPE_LABEL[d.type]}</span>
      <div class="seg" role="group" aria-label="天気">
        <button data-wx="sun" class="${SIMC.weather==='sun'?'on':''}">晴れ</button><button data-wx="rain" class="${SIMC.weather==='rain'?'on':''}">雨</button></div>
      <div class="info">入館 <b class="num">${num(RES.N)}</b>人${simMult()!==1?` <small>×${+simMult().toFixed(2)}</small>`:''}<br><small>${SIMC.dayMult?.[DATE] ? `${esc(SIMC.dayMult[DATE].note || 'この日の倍率')}・` : ''}${fmt(OPEN)}〜${fmt(CLOSE)}・10分毎は推計</small></div>
    </div>`;
}

/* ---------- マップ（スワイプで切り替え） ---------- */
function buildTrack(){
  $('#track').innerHTML = FLOORS.map(f=>{ const M = MAPS[f];
    return `<div class="slide" data-f="${f}"><div class="mapbox" data-f="${f}">
      <img src="${M.img}" width="${M.w}" height="${M.h}" alt="${f}フロアマップ" draggable="false">
      <canvas class="cg"></canvas><canvas class="cd"></canvas><span class="fl">${f}</span></div></div>` }).join('');
  for(const f of FLOORS){ const box = $(`.mapbox[data-f="${f}"]`); CV[f] = {box, glow:box.querySelector('.cg'), dots:box.querySelector('.cd')} }
  $('#pager').innerHTML = FLOORS.map(f=>`<i data-f="${f}"></i>`).join('');
  sizeCanvas();
}
function sizeCanvas(){
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for(const f of FLOORS){ const c = CV[f]; if(!c) continue;
    for(const cv of [c.glow, c.dots]){ cv.width = Math.round(c.box.clientWidth*dpr); cv.height = Math.round(c.box.clientHeight*dpr) } }
  LASTM = -1; draw(true);
}
const slideW = () => { const t = $('#track'); return t.clientWidth+12 };
function showFloor(f, smooth=true){
  FLOOR = f;
  $('#track').scrollTo({left:FLOORS.indexOf(f)*slideW(), behavior:smooth?'smooth':'instant'});
  renderFloorTabs();
}
function onTrackScroll(){
  const i = Math.round($('#track').scrollLeft/slideW()), f = FLOORS[Math.max(0, Math.min(2, i))];
  if(f!==FLOOR){ FLOOR = f; renderFloorTabs() }
}
// 表示中のフロアの高さに合わせる（フロアごとに地図の縦横比が違うため）
function fitTrack(){ const b = CV[FLOOR]?.box; if(b && b.clientHeight) $('#track').style.height = b.clientHeight+'px' }
function renderFloorTabs(){
  const m = curM();
  fitTrack();
  $('#floorTabs').innerHTML = FLOORS.map(f=>{
    let lv = 1, ppl = 0;
    if(RES){
      STOP_LIST.forEach((a,d)=>{ if(WALKDATA.stops[a].f===f) ppl += RES.cnt[m*NN+d] });
      if(f==='3F') ppl += queueLen(RES,m);
      GE.forEach((e,j)=>{ if(!e.link && e.f===f) ppl += RES.ec[m*NE+j] });
      for(const s of MAPS[f].spots){ const k = PIDX[s.a]; lv = Math.max(lv, levelOf(areaCnt(RES,m,k)/RES.cap[k])) }
      for(const [c,o] of Object.entries(CORR)) if(!o.link && o.f===f){ const k = PIDX[c]; lv = Math.max(lv, levelOf(areaCnt(RES,m,k)/RES.cap[k])) }
    }
    return `<button role="tab" aria-selected="${f===FLOOR}" class="${f===FLOOR?'on':''}" data-floor="${f}">${f}<small class="num">${num(ppl)}人</small>${lv>1?`<i class="fb ${lv===2?'l2':''}" title="${LV[lv-1]}"></i>`:''}</button>` }).join('');
  document.querySelectorAll('#pager i').forEach(i=>i.classList.toggle('on', i.dataset.f===FLOOR));
}

const DOT_COL = ['rgba(27,94,155,.78)', 'rgba(224,123,0,.92)', 'rgba(210,58,47,.95)'];
function drawDots(){
  if(!RES || !OFF || !CV['3F']) return;
  const {N, M, T0, pos} = RES, x = Math.max(0, Math.min(M-1, TF-T0)), m0 = Math.floor(x);
  const P = {}, K = {};
  for(const f of FLOORS){ const cv = CV[f].dots, ctx = cv.getContext('2d');
    if(PLAY){ ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0,0,cv.width,cv.height); ctx.globalCompositeOperation = 'source-over' }   // 再生中は軌跡を少し残す
    else ctx.clearRect(0,0,cv.width,cv.height);
    K[f] = cv.width/MAPS[f].w; P[f] = [new Path2D(), new Path2D(), new Path2D()] }
  // 一人ずつ、計算どおりの位置に置く（通路を歩いている途中も。js/walk.js）
  const o0 = m0*N;
  for(let i=0;i<N;i++){
    const p = personAt(i, x); if(!p) continue;
    const c = pos[o0+i], f = p[0], k = K[f], d = Math.max(2.2, 3.2*k);
    P[f][(c&31)<NN && c&32 ? 2 : (c&31)<NN && c&64 ? 1 : 0].rect(p[1]*k-d/2, p[2]*k-d/2, d, d);
  }
  for(const f of FLOORS){ const ctx = CV[f].dots.getContext('2d'); P[f].forEach((p,j)=>{ ctx.fillStyle = DOT_COL[j]; ctx.fill(p) }) }
}
// ?debug で開いたとき：通路（js/walkdata.js）と立つ所を描く
const DEBUG = /debug/.test(location.search);
const polyPath = (pts, k) => { const p = new Path2D(); pts.forEach(([x,y],j)=>j ? p.lineTo(x*k, y*k) : p.moveTo(x*k, y*k)); return p };
function drawWalkDebug(f, ctx, k){
  ctx.save(); ctx.lineWidth = 2; ctx.font = `${Math.round(10*k+4)}px sans-serif`;
  for(const e of GE){ if(e.link || e.f!==f) continue; ctx.strokeStyle = e.hot ? 'rgba(210,40,40,.85)' : 'rgba(0,150,80,.85)'; ctx.stroke(polyPath(e.pts, k)) }
  ctx.fillStyle = 'rgba(0,90,200,.6)';
  STOP_LIST.forEach((a,d)=>{ if(SGEO[d].f!==f) return; for(const g of SGEO[d].paths){ const [x,y] = g.pts[0]; ctx.fillRect(x*k-1, y*k-1, 2, 2) } });
  ctx.fillStyle = 'rgba(0,120,60,.95)';
  for(const [n,[x,y]] of Object.entries(WALKDATA.floors[f].nodes)){ ctx.beginPath(); ctx.arc(x*k, y*k, 4, 0, 7); ctx.fill(); ctx.fillText(n, x*k+5, y*k-4) }
  ctx.restore();
}
// 通路の混み具合：やや混雑はオレンジ、混雑は赤の太い線（幅は通路の幅に合わせる）
function drawCorr(f, ctx, k, m){
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for(const [c,o] of Object.entries(CORR)){ if(o.link || o.f!==f) continue;
    const j = PIDX[c], L = levelOf(areaCnt(RES,m,j)/RES.cap[j]), sel = SEL===c;
    if(L<2 && !sel) continue;
    for(const e of o.edges){ const g = GE[e], path = polyPath(g.pts, k), w = Math.max(5, g.width/WALKDATA.mPerPx)*k;
      if(L>1){ ctx.strokeStyle = L===3 ? 'rgba(210,58,47,.45)' : 'rgba(224,150,30,.4)'; ctx.lineWidth = w; ctx.stroke(path) }
      if(sel){ ctx.setLineDash([6*k,5*k]); ctx.strokeStyle = 'rgba(22,50,79,.85)'; ctx.lineWidth = 2.5*k; ctx.stroke(path); ctx.setLineDash([]) } }
  }
  ctx.restore();
}
// 混んでいるエリアをぼんやり赤く（文字は出さない）。選んだエリアは点線の輪
function drawGlow(m){
  for(const f of FLOORS){ const cv = CV[f].glow, ctx = cv.getContext('2d'), k = cv.width/MAPS[f].w;
    ctx.clearRect(0,0,cv.width,cv.height);
    for(const s of MAPS[f].spots){ const j = PIDX[s.a], L = levelOf(areaCnt(RES,m,j)/RES.cap[j]);
      if(L>1){ const g = ctx.createRadialGradient(s.x*k, s.y*k, 0, s.x*k, s.y*k, s.r*k*.85);
        const col = L===3 ? '210,58,47' : '217,154,30';
        g.addColorStop(0, `rgba(${col},${L===3?.42:.28})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x*k, s.y*k, s.r*k*.85, 0, Math.PI*2); ctx.fill() }
      if(SEL===s.a){ ctx.save(); ctx.setLineDash([6*k,5*k]); ctx.lineWidth = 2.5*k; ctx.strokeStyle = 'rgba(22,50,79,.8)';
        ctx.beginPath(); ctx.arc(s.x*k, s.y*k, s.r*k*.62, 0, Math.PI*2); ctx.stroke(); ctx.restore() }
    }
    drawCorr(f, ctx, k, m);
    if(DEBUG) drawWalkDebug(f, ctx, k);
  }
}

/* ---------- 数字・再生バー ---------- */
function renderStats(m){
  const q = queueLen(RES,m), qx = RES.cnt[m*NN+N_QX], wk = walking(RES,m);
  const hot = ORDER.filter((a,k)=>areaCnt(RES,m,k)/RES.cap[k]>=.9);
  $('#stats').innerHTML = `
    <div class="st"><div class="l">館内</div><div class="v num">${num(inside(RES,m))}<small>人</small></div><div class="s">移動中 ${num(wk)}人</div></div>
    <div class="st ${qx?'bad':''}"><div class="l">ショーの待ち列</div><div class="v num">${num(q)}<small>人</small></div><div class="s">${qx?`${AREAS[SIMC.pool.spill].short}に${num(qx)}人`:'&nbsp;'}</div></div>
    <div class="st ${hot.length?'bad':''}"><div class="l">混雑（エリア・通路）</div><div class="v num">${hot.length}<small>か所</small></div><div class="s">${hot.length?hot.map(a=>AREAS[a].short).join('・'):'なし'}</div></div>`;
}
function renderSpark(){
  const W = 1000, H = 30, {M, T0} = RES, xs = m => m/(M-1)*W;
  let pk = 1; for(let m=0;m<M;m++) pk = Math.max(pk, inside(RES,m));
  const y = v => (H-v/pk*(H-2)).toFixed(1);
  let p = `M0,${H}`; for(let m=0;m<M;m+=3) p += ` L${xs(m).toFixed(1)},${y(inside(RES,m))}`; p += ` L${W},${H} Z`;
  let q = ''; for(let m=0;m<M;m+=3) q += `${m?'L':'M'}${xs(m).toFixed(1)},${y(queueLen(RES,m))}`;
  let ev = ''; for(const e of RES.EVS) if(e.main) ev += `<rect x="${xs(e.st-T0)}" y="0" width="${e.dur/(M-1)*W}" height="${H}" class="sp-ev"/>`;
  $('#spark').setAttribute('viewBox', `0 0 ${W} ${H}`);
  $('#spark').innerHTML = `${ev}<path d="${p}" class="sp-area"/><path d="${q}" class="sp-q"/>`;
  // 時刻の目盛り（2時間ごと）と、何のグラフかの説明
  const tk = []; for(let h=Math.ceil(T0/60); h*60<T0+M; h++) if(h%2===0) tk.push(`<span style="left:${((h*60-T0)/(M-1)*100).toFixed(2)}%">${h}時</span>`);
  $('#sparkTicks').innerHTML = tk.join('');
  $('#sparkCap').innerHTML = `<i class="k-a"></i>館内の人数<i class="k-q"></i>待ち列<i class="k-e"></i>ショー`;
  const tm = $('#time'); tm.min = OPEN; tm.max = CLOSE-1;
  $('#speedBtn').textContent = `${SPEED}分/秒`;
}
function renderMinute(m){
  const t = RES.T0+m;
  $('#clk').textContent = fmt(t);
  if(document.activeElement!==$('#time')) $('#time').value = t;
  renderStats(m); renderFloorTabs(); drawGlow(m);
}
function draw(force){
  if(!RES) return;
  drawDots();
  const m = curM();
  if(force || m!==LASTM){ LASTM = m; renderMinute(m) }
}
function setTime(t){ TF = Math.max(OPEN, Math.min(CLOSE-1, t)); ST = Math.floor(TF); simSave(); draw() }
let _last = 0;
function setPlay(on){
  PLAY = on; $('#playBtn').textContent = on ? '❚❚' : '▶'; $('#playBtn').classList.toggle('on', on);
  $('#playBtn').setAttribute('aria-label', on ? '停止' : '再生');
  if(on){ if(TF>=CLOSE-2) TF = OPEN; _last = 0; requestAnimationFrame(tick) } else { ST = Math.floor(TF); simSave(); draw() }
}
function tick(ts){
  if(!PLAY) return;
  if(_last) TF += Math.min(.25, (ts-_last)/1000)*SPEED;
  _last = ts;
  if(TF>=CLOSE-1){ TF = CLOSE-1; setPlay(false); return }
  draw(); requestAnimationFrame(tick);
}
// その時刻・エリアをマップで見る
function showOnMap(a, t){
  SEL = a; if(t!=null) TF = Math.max(OPEN, Math.min(CLOSE-1, t)); ST = Math.floor(TF); simSave();
  location.hash = '#flow';
  requestAnimationFrame(()=>{ const fs = a ? floorsOf(a) : []; if(fs.length) showFloor(fs.includes(FLOOR) ? FLOOR : fs[0], false); LASTM = -1; draw(true) });
}

/* ---------- エリアのシート（混み具合・メモを書く） ---------- */
function areaChart(k, m){
  const {M, T0, cap} = RES, W = 320, H = 90, L = 26, B = 14, x = j => L+j/(M-1)*(W-L-4), c = cap[k];
  let vmax = 0; for(let j=0;j<M;j++) vmax = Math.max(vmax, areaCnt(RES,j,k));
  const ymax = Math.max(c*1.25, vmax)*1.05, y = v => (H-B-v/ymax*(H-B-4)).toFixed(1);
  let p = ''; for(let j=0;j<M;j+=2) p += `${j?'L':'M'}${x(j).toFixed(1)},${y(areaCnt(RES,j,k))}`;
  const ticks = []; for(let h=Math.ceil(T0/60); h*60<T0+M; h+=2) ticks.push(`<text class="tx" x="${x(h*60-T0)}" y="${H-2}" text-anchor="middle">${h}時</text>`);
  return `<svg viewBox="0 0 ${W} ${H}" aria-label="1日の人数の推移">
    <rect class="z3" x="${L}" y="0" width="${W-L-4}" height="${y(c*.9)}"/><rect class="z2" x="${L}" y="${y(c*.9)}" width="${W-L-4}" height="${y(c*.6)-y(c*.9)}"/>
    <text class="tx" x="${L-3}" y="${+y(c)+3}" text-anchor="end">${num(c)}</text>${ticks.join('')}
    <path class="ln" d="${p}"/><line class="nw" x1="${x(m)}" x2="${x(m)}" y1="0" y2="${H-B}"/>
    ${cntPts(ORDER[k]).map(o=>`<circle class="cntpt" cx="${x(o.t-T0).toFixed(1)}" cy="${y(Math.min(o.count, ymax))}" r="3.5"><title>${fmt(o.t)} 数えた ${o.count}人</title></circle>`).join('')}</svg>`;
}
// この日・このエリアで数えた人数（グラフに点で出す）
const cntPts = a => MEMOS.filter(x=>x.area===a && x.date===DATE && x.count!=null && x.t>=RES.T0 && x.t<RES.T0+RES.M);

/* ---------- 人数を数える（目視のカウンター） ---------- */
// 水族館の回答（2026-12-16）：目で数えるのが大変。数えやすい仕組みがあると、より正確な数値が出せる
let CNT = {n:0, touched:false};
const cntPred = (a, t) => { const k = ORDER.indexOf(a), m = Math.max(0, Math.min(RES.M-1, t-RES.T0)); return areaCnt(RES, m, k) };
function cntRefresh(){
  const el = $('#cntV'); if(!el) return;
  el.textContent = CNT.n;
  const a = $('#cntBox').dataset.area, [h,mi] = ($('#cntT').value || '0:0').split(':').map(Number), t = h*60+mi;
  const p = Math.round(cntPred(a, t));
  $('#cntCmp').textContent = !CNT.touched ? `予想 ${num(p)}人（${fmt(t)}）`
    : `予想 ${num(p)}人に対して ${p ? Math.round(CNT.n/p*100) : '—'}%（${fmt(t)}）`;
}
function cntBox(a, t, ed){
  CNT = {n: ed?.count ?? 0, touched: ed?.count!=null};
  const today = DATE===todayStr();
  return `<div class="cnt" id="cntBox" data-area="${a}">
      <div class="cnt-h"><span>数えた人数</span><b id="cntV" class="num">${CNT.n}</b><span>人</span><small id="cntCmp" class="muted"></small></div>
      <div class="cnt-b">${[-1,1,5,10].map(d=>`<button class="btn" data-cnt="${d}" aria-label="${d>0?'+':''}${d}人">${d>0?'+':'−'}${Math.abs(d)}</button>`).join('')}
        <button class="btn" data-cnt="0" aria-label="0に戻す">0</button></div>
      <div class="f"><span>記録する時刻</span><span class="u"><input type="time" id="cntT" value="${fmt(t).padStart(5,'0')}">${today ? '<button class="btn sq" data-act="cntNow">今</button>' : ''}</span></div>
    </div>`;
}
function openArea(a, t=null, editId=null){
  const ed = editId ? MEMOS.find(x=>x.id===editId) : null;
  if(ed){ a = ed.area; t = ed.t }
  if(!AREAS[a]) return;
  if(t!=null) TF = Math.max(OPEN, Math.min(CLOSE-1, t));
  SEL = a; LASTM = -1; draw(true);
  const k = ORDER.indexOf(a), m = curM(), v = areaCnt(RES,m,k), r = v/RES.cap[k], L = levelOf(r);
  const prev = MEMOS.filter(x=>x.area===a && x.date===DATE && x.id!==editId).sort((p,q)=>p.t-q.t);
  $('#sheet').innerHTML = `<div class="grab"></div>
    <h3 id="sheetTitle">${ab(a)}${AREAS[a].name}</h3>
    <div class="sub">${dateLabel(DATE)} ${fmt(RES.T0+m)}・${floorsOf(a).join('・')}・${wxLabel(SIMC.weather)}${simMult()!==1?`・入館×${+simMult().toFixed(2)}`:''}${isCorr(a)?'・通路':''}</div>
    ${AREAS[a].focus ? `<p class="note">${esc(AREAS[a].focus)}</p>` : ''}
    <div class="big"><b class="num">${num(v)}人</b>${isCorr(a)
      ? `<span>密度 <b class="num" style="font-size:18px">${denTx(k,m)}</b>（${num(RES.cap[k]/CORR_DEN)}㎡）</span>`
      : `<span>目安 ${num(RES.cap[k])}人の <b class="num" style="font-size:18px">${Math.round(r*100)}%</b></span>`}<span class="lvl l${L}">${LV[L-1]}</span>
      ${stuckIn(RES,m,k) ? `<span class="muted">${isCorr(a)?'先に進めず止まっている':'出られず止まっている'} ${num(stuckIn(RES,m,k))}人</span>` : ''}
      ${k===RES.spill && RES.cnt[m*NN+N_QX] ? `<span class="muted">うち待ち列 ${num(RES.cnt[m*NN+N_QX])}人</span>` : ''}</div>
    ${areaChart(k, m)}
    ${prev.length ? `<div class="prev">${prev.map(x=>`<div><small>${fmt(x.t)}・予想${x.pct}%${x.count!=null?`・数えた ${x.count}人`:''}${x.photos?.length?`・写真${x.photos.length}枚`:''}</small>${esc(x.text)}</div>`).join('')}</div>` : ''}
    ${cntBox(a, ed ? ed.t : RES.T0+m, ed)}
    <label for="memoTx" class="muted">${ed ? 'メモを直す' : 'メモ'}</label>
    <textarea id="memoTx" placeholder="${isCorr(a) ? '例：ショー後にこの通路で人が止まる。立ち止まらないよう声かけ' : '例：ショー前に待ち列が近海まで伸びる。誘導スタッフを1人追加'}">${ed ? esc(ed.text) : ''}</textarea>
    <div class="phs" id="sheetPh"></div>
    <label class="btn phadd">写真を追加<input type="file" id="phIn" accept="image/*" multiple hidden></label>
    <div class="acts"><button class="btn" data-act="sheetClose">閉じる</button>
      <button class="btn pri" data-act="memoSave" data-area="${a}" ${editId?`data-id="${editId}"`:''}>保存</button></div>`;
  phDrop(); SHEET_PH = (ed?.photos || []).map(id=>({id})); SHEET_PH_DEL = [];
  $('#sheet').hidden = false; $('#scrim').hidden = false;
  cntRefresh(); renderSheetPh();
}
function closeSheet(){ $('#sheet').hidden = true; $('#scrim').hidden = true; phDrop() }

/* ---------- メモの写真（保存は js/photos.js） ---------- */
const phThumb = (id, src) => `<button class="ph" data-act="phView" aria-label="写真を大きく見る"><img ${src ? `src="${src}"` : `data-ph="${id}"`} alt="写真"></button>`;
function renderSheetPh(){
  const el = $('#sheetPh'); if(!el) return;
  el.innerHTML = SHEET_PH.map((p,i)=>`<div class="phw">${phThumb(p.id, p.url)}<button class="phrm" data-act="phRm" data-i="${i}" aria-label="この写真を外す">×</button></div>`).join('');
  phFill(el);
}
// 保存しないで閉じたとき：追加しただけの写真の URL を捨てる
function phDrop(){ for(const p of SHEET_PH) if(p.blob) URL.revokeObjectURL(p.url); SHEET_PH = []; SHEET_PH_DEL = [] }
async function phAdd(files){
  const list = [...files].filter(f=>f.type.startsWith('image/')); if(!list.length) return;
  const keep = SHEET_PH;
  for(const f of list){ const blob = await phShrink(f); if(keep!==SHEET_PH) return;   // 縮めている間にシートを閉じた
    SHEET_PH.push({id:phId(), blob, url:URL.createObjectURL(blob), at:Date.now()}); renderSheetPh() }
}
function phRemove(i){
  const [p] = SHEET_PH.splice(i, 1); if(!p) return;
  if(p.blob) URL.revokeObjectURL(p.url); else SHEET_PH_DEL.push(p.id);   // 保存済みの写真は「保存」を押したときに消す
  renderSheetPh();
}
function phView(src){ if(!src) return; $('#phBig').src = src; $('#phView').showModal() }
// メモか数えた人数のどちらかがあれば保存。時刻は「記録する時刻」、予想（people・pct）はその時刻の値
async function saveMemo(btn){
  const text = $('#memoTx').value.trim(), count = CNT.touched ? CNT.n : null, photos = SHEET_PH.map(p=>p.id);
  if(!text && count==null && !photos.length){ $('#memoTx').focus(); return }
  const add = SHEET_PH.filter(p=>p.blob);
  if(add.length){ btn.disabled = true;
    try{ await phPut(add) }catch(e){ btn.disabled = false; alert('写真を保存できませんでした。スマホの空き容量を確認してください。'); return }
    for(const p of add){ _phUrl.set(p.id, p.url); delete p.blob } }   // 保存した写真の URL はそのまま一覧の表示に使う
  phDel(SHEET_PH_DEL).catch(()=>{}); phForget(SHEET_PH_DEL);
  const [h,mi] = ($('#cntT').value || '').split(':').map(Number);
  const a = btn.dataset.area, k = ORDER.indexOf(a);
  const t = isFinite(h) && isFinite(mi) ? Math.max(RES.T0, Math.min(RES.T0+RES.M-1, h*60+mi)) : RES.T0+curM();
  const v = cntPred(a, t), pred = {t, people:Math.round(v), pct:Math.round(v/RES.cap[k]*100)};
  if(btn.dataset.id){ const x = MEMOS.find(x=>x.id===btn.dataset.id);
    if(x) Object.assign(x, pred, {text, count, photos, updated:new Date().toISOString()}) }
  else MEMOS.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6), date:DATE, area:a, ...pred,
      weather:SIMC.weather, mult:+simMult().toFixed(2), text, count, photos, created:new Date().toISOString()});
  memoSave(); closeSheet(); renderBadges(); if(VIEW==='memo') renderMemo();
  LASTM = -1; draw(true);
}

/* ---------- 混雑予想 ---------- */
function renderForecast(){
  const sh = RES.EVS.filter(e=>e.main);
  let o = `<h2>混雑予想<small>${dateLabel(DATE)}・${wxLabel(SIMC.weather)}・入館 ${num(RES.N)}人</small></h2>
    <p class="note">エリアは目安人数の90%以上、通路は密度${(CORR_DEN*.9).toFixed(1)}人/㎡以上が3分以上続く時間帯。「マップで見る」でその時刻の人の流れへ移ります。</p>
    <div class="bar2"><div class="segl" role="group" aria-label="表示する混雑">
      <button data-wf="all" class="${WARN_FILTER==='all'?'on':''}">すべて（${WARN.length}）</button>
      <button data-wf="area" class="${WARN_FILTER==='area'?'on':''}">エリア（${WARN.filter(w=>!isCorr(ORDER[w.k])).length}）</button>
      <button data-wf="corr" class="${WARN_FILTER==='corr'?'on':''}">通路（${WARN.filter(w=>isCorr(ORDER[w.k])).length}）</button></div></div>`;
  const wl = WARN.filter(w=>WARN_FILTER==='all' || (WARN_FILTER==='corr')===isCorr(ORDER[w.k]));
  o += wl.length ? wl.map(w=>{ const a = ORDER[w.k], c = isCorr(a);
    return `<div class="card w ${c?'cr':''}"><div class="h"><span class="tm num">${fmt(RES.T0+w.a)}〜${fmt(RES.T0+w.b)}</span>
        <span>${ab(a)}${esc(AREAS[a].name)}</span>
        <span class="pk num">${c ? `最大${(w.pk*CORR_DEN).toFixed(1)}人/㎡` : `最大${Math.round(w.pk*100)}%`}</span></div>
      <div class="why">${w.why.map(esc).join('／')}</div>
      <div class="acts"><button class="btn" data-act="map" data-a="${a}" data-t="${RES.T0+w.pkM}">マップで見る</button>
        <button class="btn" data-act="memo" data-a="${a}" data-t="${RES.T0+w.pkM}">メモを書く</button></div></div>` }).join('')
    : '<div class="card empty">混雑する所はありません</div>';
  o += `<h2>ショープールのショーと待ち列<small>席${num(SIMC.pool.seats)}・入口前に${num(SIMC.pool.front)}人まで</small></h2>`;
  o += sh.length ? `<div class="card shows">${sh.map(e=>`<div class="show"><span class="t num">${fmt(e.st)}</span>
      <div class="kv"><span>向かう <b class="num">${num(e.deciders)}</b>人</span><span>着席 <b class="num">${num(e.seats.length)}</b>人</span>
        ${e.gaveUp?`<span class="bad">入れず <b class="num">${num(e.gaveUp)}</b>人</span>`:''}</div>
      <div class="kv"><span>最大の列 <b class="num">${num(e.qMax)}</b>人（${fmt(e.qMaxAt)}）</span>
        <span class="${e.spillMax>0?'bad':''}">${AREAS[SIMC.pool.spill].short}へ <b class="num">${num(Math.max(0,e.spillMax))}</b>人</span>
        <span>平均待ち <b class="num">${e.seats.length?(e.waitSum/e.seats.length).toFixed(0):'—'}</b>分</span></div></div>`).join('')}</div>`
    : '<div class="card empty">この日はショープールのショーがありません</div>';
  // 比較
  o += `<h2>比較</h2><div class="card" style="display:grid;gap:8px">
    <p class="note">${BASE ? `基準：${esc(BASE.label)}${baseOk() ? '' : '（日付・営業時間が違うため比べられません）'}` : '今の結果を基準にしてから天気（晴れ・雨）を切り替えると、最大値を並べて比べられます。'}</p>
    <div class="bar2"><button class="btn" data-act="baseSet">今の結果を基準にする</button>${BASE?'<button class="btn" data-act="baseClr">比較をやめる</button>':''}</div>`;
  if(baseOk()){
    const mx = (r,k) => { let b = 0; for(let m=0;m<r.M;m++) b = Math.max(b, areaCnt(r,m,k)/r.cap[k]); return b };
    const mq = r => { let b = 0; for(let m=0;m<r.M;m++) b = Math.max(b, queueLen(r,m)); return b };
    const row = (name, a, b, f) => { const d = Math.round(b)-Math.round(a); return `<tr><td>${name}</td><td class="num">${f(a)}</td><td class="num ${d>0?'bad':d<0?'good':''}">${f(b)}</td></tr>` };
    const pct = v => Math.round(v*100)+'%';
    o += `<table class="cmpt"><thead><tr><th>最大値</th><th>基準</th><th>今</th></tr></thead><tbody>
      ${row('ショーの待ち列', mq(BASE), mq(RES), num)}
      ${ORDER.filter(a=>!isCorr(a) || CORR[a].hot).map(a=>{ const k = PIDX[a]; return row(`${ab(a)}${AREAS[a].short}`, mx(BASE,k)*100, mx(RES,k)*100, v=>pct(v/100)) }).join('')}
      </tbody></table>`;
  }
  o += '</div>';
  o += `<h2>結果を保存</h2><div class="card" style="display:grid;gap:8px">
    <div class="bar2"><button class="btn" data-act="csv">結果をCSVで保存</button></div>
    <p class="note">10分ごとの館内・エリア別・狭い通路の最大人数、通路を移動中、待ち列。</p></div>`;
  $('#v-forecast').innerHTML = o;
}
const baseOk = () => BASE && RES && BASE.date===DATE && BASE.T0===RES.T0 && BASE.M===RES.M;
function setBase(){
  BASE = {date:DATE, T0:RES.T0, M:RES.M, NP:RES.NP, cnt:RES.cnt.slice(), pc:RES.pc.slice(), cap:RES.cap.slice(), spill:RES.spill,
    label:`${dateLabel(DATE)}・${wxLabel(SIMC.weather)}`};
}

/* ---------- メモ ---------- */
function renderMemo(){
  const list = MEMOS.filter(x=>MEMO_FILTER==='all' || x.date===DATE).sort((p,q)=>(q.date.localeCompare(p.date)) || p.t-q.t);
  $('#v-memo').innerHTML = `<h2>メモ<small>マップのエリア・通路をタップして書けます</small></h2>
    <div class="bar2"><div class="segl" role="group" aria-label="表示するメモ">
        <button data-mf="day" class="${MEMO_FILTER==='day'?'on':''}">${dateLabel(DATE)}</button><button data-mf="all" class="${MEMO_FILTER==='all'?'on':''}">すべて（${MEMOS.length}）</button></div>
      <button class="btn" data-act="memoCopy" ${list.length?'':'disabled'}>文字でコピー</button></div>
    ${list.length ? list.map(x=>{ const L = levelOf(x.pct/100);
      return `<div class="card memo"><div class="h">${ab(x.area)}<b>${AREAS[x.area].name}</b>
          <span class="num">${dateLabel(x.date)} ${fmt(x.t)}</span><span class="lvl l${L}">予想 ${x.pct}%・${num(x.people)}人</span></div>
        ${x.count!=null ? `<div class="cntline">数えた <b class="num">${num(x.count)}</b>人（予想の${x.people ? Math.round(x.count/x.people*100) : '—'}%）</div>` : ''}
        ${x.text ? `<div class="tx">${esc(x.text)}</div>` : ''}
        ${x.photos?.length ? `<div class="phs">${x.photos.map(id=>phThumb(id)).join('')}</div>` : ''}
        <div class="meta">${wxLabel(x.weather)}${x.mult!==1?`・入館×${x.mult}`:''}の予想で記録</div>
        <div class="acts"><button class="btn" data-act="memoMap" data-id="${x.id}">マップで見る</button>
          <button class="btn" data-act="memoEdit" data-id="${x.id}">直す</button>
          <button class="btn danger" data-act="memoDel" data-id="${x.id}">削除</button></div></div>` }).join('')
      : `<div class="card empty">${MEMO_FILTER==='day'?'この日のメモはまだありません':'メモはまだありません'}</div>`}`;
  phFill($('#v-memo'));
}
function memoText(){
  return MEMOS.filter(x=>MEMO_FILTER==='all' || x.date===DATE).sort((p,q)=>p.date.localeCompare(q.date) || p.t-q.t)
    .map(x=>`【${dateLabel(x.date)} ${fmt(x.t)} ${AREAS[x.area].name}（予想${x.pct}%・${x.people}人・${wxLabel(x.weather)}）】`
      + (x.count!=null ? `\n数えた ${x.count}人` : '') + (x.text ? `\n${x.text}` : '') + (x.photos?.length ? `\n（写真${x.photos.length}枚）` : '')).join('\n\n');
}
async function memoGo(id){
  const x = MEMOS.find(x=>x.id===id); if(!x) return;
  if(x.date!==DATE) goDay(x.date);
  if(x.weather!==SIMC.weather){ SIMC.weather = x.weather; simSave(); runNow() }
  showOnMap(x.area, x.t);
}

/* ---------- 結果を CSV で保存 ---------- */
function exportCsv(){
  const {T0, M} = RES, cols = ORDER.filter(a=>!isCorr(a) || CORR[a].hot).map(a=>PIDX[a]);
  const bySlot = Object.fromEntries(RES.slots.map(s=>[s.t, s]));
  const mx = (t, f) => { let b = 0; for(let m=Math.max(0,t-T0); m<Math.min(M,t-T0+10); m++) b = Math.max(b, f(m)); return b };
  const lines = [['時刻','入館（仮・10分）','館内','通路を移動中', ...cols.map(k=>(isCorr(ORDER[k])?'通路：':'')+AREAS[ORDER[k]].name), 'ショープール待ち列', `うち${AREAS[SIMC.pool.spill].name}`].join(',')];
  for(let t=Math.floor(T0/10)*10; t<T0+M; t+=10)
    lines.push([fmt(t), bySlot[t] ? Math.round(bySlot[t].n*simMult()) : '', mx(t,m=>inside(RES,m)), mx(t,m=>walking(RES,m)), ...cols.map(k=>Math.round(mx(t,m=>areaCnt(RES,m,k)))),
      mx(t,m=>queueLen(RES,m)), mx(t,m=>RES.cnt[m*NN+N_QX])].join(','));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')], {type:'text/csv'}));
  a.download = `人の流れ_${DATE}_${wxLabel(SIMC.weather)}.csv`; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}

/* ---------- タブ ---------- */
function renderBadges(){
  const wb = $('#warnBadge'), mb = $('#memoBadge'), n = MEMOS.filter(x=>x.date===DATE).length;
  wb.hidden = !WARN.length; wb.textContent = WARN.length;
  mb.hidden = !n; mb.textContent = n; mb.classList.add('memo');
}
function renderView(){
  if(!RES) return;
  if(VIEW==='forecast') renderForecast();
  if(VIEW==='memo') renderMemo();
  if(VIEW==='settings') renderAdmin();
}
function route(){
  const v = (location.hash || '#flow').slice(1);
  VIEW = ['flow','forecast','memo','settings'].includes(v) ? v : 'flow';
  for(const x of ['flow','forecast','memo','settings']) $('#v-'+x).hidden = x!==VIEW;
  document.querySelectorAll('#tabbar a').forEach(a=>a.classList.toggle('on', a.dataset.v===VIEW));
  $('#player').hidden = VIEW!=='flow'; document.body.classList.toggle('has-player', VIEW==='flow');
  if(VIEW!=='flow' && PLAY) setPlay(false);
  renderView();
  if(VIEW==='flow') requestAnimationFrame(()=>{ sizeCanvas(); showFloor(FLOOR, false) });
  window.scrollTo(0,0);
}

/* ---------- 操作 ---------- */
document.addEventListener('DOMContentLoaded', ()=>{
  buildTrack();
  const track = $('#track');
  let _sr = 0; track.addEventListener('scroll', ()=>{ cancelAnimationFrame(_sr); _sr = requestAnimationFrame(onTrackScroll) }, {passive:true});
  new ResizeObserver(()=>{ sizeCanvas(); track.scrollTo({left:FLOORS.indexOf(FLOOR)*slideW(), behavior:'instant'}) }).observe(track);

  // マップのタップ → そのエリアのシート
  track.addEventListener('click', e=>{
    const box = e.target.closest('.mapbox'); if(!box || !RES) return;
    const f = box.dataset.f, M = MAPS[f], r = box.getBoundingClientRect();
    const x = (e.clientX-r.left)/r.width*M.w, y = (e.clientY-r.top)/r.height*M.h;
    // 通路の線の近く（8px 以内）なら通路、そうでなければエリア
    let bc = null, bcd = 8;
    for(const [c,o] of Object.entries(CORR)){ if(o.link || o.f!==f) continue;
      for(const e of o.edges){ const P = GE[e].pts;
        for(let j=1;j<P.length;j++){ const d = segDist(x, y, P[j-1], P[j]); if(d<bcd){ bcd = d; bc = c } } } }
    if(bc) return openArea(bc);
    let best = null, bd = 1e9;
    for(const s of M.spots){ const d = Math.hypot(x-s.x, y-s.y)/s.r; if(d<1 && d<bd){ bd = d; best = s } }
    if(best) openArea(best.a);
    else if(SEL){ SEL = null; LASTM = -1; draw(true) }
  });

  $('#time').addEventListener('input', e=>{ if(PLAY) setPlay(false); setTime(+e.target.value) });
  $('#playBtn').addEventListener('click', ()=>setPlay(!PLAY));
  $('#speedBtn').addEventListener('click', ()=>{ SPEED = SPEEDS[(SPEEDS.indexOf(SPEED)+1)%SPEEDS.length]; $('#speedBtn').textContent = `${SPEED}分/秒` });
  $('#scrim').addEventListener('click', closeSheet);
  $('#phView').addEventListener('click', e=>{ if(e.target.id==='phView') e.target.close() });   // 写真の外を押すと閉じる
  window.addEventListener('hashchange', route);

  document.addEventListener('click', async e=>{
    const b = e.target.closest('button'); if(!b) return;
    if(b.dataset.floor) return showFloor(b.dataset.floor);
    if(b.dataset.cnt!=null){ const d = +b.dataset.cnt; CNT.n = d===0 ? 0 : Math.max(0, CNT.n+d); CNT.touched = true; return cntRefresh() }
    if(b.dataset.wx){ if(b.dataset.wx!==SIMC.weather){ SIMC.weather = b.dataset.wx; simSave(); runNow() } return }
    if(b.dataset.mf){ MEMO_FILTER = b.dataset.mf; return renderMemo() }
    if(b.dataset.wf){ WARN_FILTER = b.dataset.wf; return renderForecast() }
    const act = b.dataset.act; if(!act) return;
    if(act==='prev') goDay(addDays(DATE,-1));
    if(act==='next') goDay(addDays(DATE,1));
    if(act==='map') showOnMap(b.dataset.a || null, +b.dataset.t);
    if(act==='memo') openArea(b.dataset.a, +b.dataset.t);
    if(act==='sheetClose') closeSheet();
    if(act==='memoSave') saveMemo(b);
    if(act==='phRm') phRemove(+b.dataset.i);
    if(act==='phView') phView(b.querySelector('img')?.src);
    if(act==='phClose') $('#phView').close();
    if(act==='memoMap') memoGo(b.dataset.id);
    if(act==='memoEdit'){ const x = MEMOS.find(x=>x.id===b.dataset.id); if(!x) return;
      if(x.date!==DATE) goDay(x.date); openArea(null, null, x.id) }
    if(act==='memoDel'){ const x = MEMOS.find(x=>x.id===b.dataset.id);
      if(x && confirm(`${AREAS[x.area].name}（${dateLabel(x.date)} ${fmt(x.t)}）のメモを削除しますか？\n元に戻せません。`)){
        MEMOS = MEMOS.filter(y=>y!==x); memoSave(); renderBadges(); renderMemo();
        if(x.photos?.length){ phDel(x.photos).catch(()=>{}); phForget(x.photos) } } }
    if(act==='memoCopy'){ try{ await navigator.clipboard.writeText(memoText()); b.textContent = 'コピーしました' }catch(err){ b.textContent = 'コピーできませんでした' }
      setTimeout(()=>{ b.textContent = '文字でコピー' }, 1800) }
    if(act==='baseSet'){ setBase(); renderForecast() }
    if(act==='baseClr'){ BASE = null; renderForecast() }
    if(act==='csv') exportCsv();
    if(act==='cntNow'){ const d = new Date(); $('#cntT').value = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; return cntRefresh() }
  });
  document.addEventListener('change', e=>{
    const el = e.target;
    if(el.id==='dateIn') return goDay(el.value);
    if(el.id==='cntT') return cntRefresh();
    if(el.id==='phIn'){ phAdd(el.files); el.value = '' }
  });
  document.addEventListener('keydown', e=>{ if(e.key==='Escape' && !$('#sheet').hidden && !$('#phView').open) closeSheet() });

  runNow();
  route();
});
