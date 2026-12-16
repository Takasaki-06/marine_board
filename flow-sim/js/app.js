/* =========================================================
   画面：人の流れ（マップ）・混雑予想・メモ・設定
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
let _runT = null;
function runNow(){
  clearTimeout(_runT);
  RES = simulate(); buildOffsets(RES.N); WARN = simWarnings(RES);
  TF = Math.max(OPEN, Math.min(CLOSE-1, TF)); LASTM = -1;
  renderTop(); renderSpark(); renderBadges(); renderView(); draw(true);
}
const rerun = (delay=150) => { clearTimeout(_runT); _runT = setTimeout(runNow, delay) };
function changed(){ simSave(); rerun() }
function goDay(s){ if(!s) return; setDay(s); simSave(); $('#v-settings').dataset.key = ''; runNow() }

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
    <div class="sub">${dateLabel(DATE)} ${fmt(RES.T0+m)}・${floorsOf(a).join('・')}・${wxLabel(SIMC.weather)}${SIMC.mult!==1?`・入館×${SIMC.mult}`:''}${isCorr(a)?'・通路':''}</div>
    ${AREAS[a].focus ? `<p class="note">${esc(AREAS[a].focus)}</p>` : ''}
    <div class="big"><b class="num">${num(v)}人</b>${isCorr(a)
      ? `<span>密度 <b class="num" style="font-size:18px">${denTx(k,m)}</b>（${num(RES.cap[k]/CORR_DEN)}㎡）</span>`
      : `<span>目安 ${num(RES.cap[k])}人の <b class="num" style="font-size:18px">${Math.round(r*100)}%</b></span>`}<span class="lvl l${L}">${LV[L-1]}</span>
      ${stuckIn(RES,m,k) ? `<span class="muted">${isCorr(a)?'先に進めず止まっている':'出られず止まっている'} ${num(stuckIn(RES,m,k))}人</span>` : ''}
      ${k===RES.spill && RES.cnt[m*NN+N_QX] ? `<span class="muted">うち待ち列 ${num(RES.cnt[m*NN+N_QX])}人</span>` : ''}</div>
    ${areaChart(k, m)}
    ${prev.length ? `<div class="prev">${prev.map(x=>`<div><small>${fmt(x.t)}・予想${x.pct}%${x.count!=null?`・数えた ${x.count}人`:''}</small>${esc(x.text)}</div>`).join('')}</div>` : ''}
    ${cntBox(a, ed ? ed.t : RES.T0+m, ed)}
    <label for="memoTx" class="muted">${ed ? 'メモを直す' : 'メモ'}</label>
    <textarea id="memoTx" placeholder="${isCorr(a) ? '例：ショー後にこの通路で人が止まる。立ち止まらないよう声かけ' : '例：ショー前に待ち列が近海まで伸びる。誘導スタッフを1人追加'}">${ed ? esc(ed.text) : ''}</textarea>
    <div class="acts"><button class="btn" data-act="sheetClose">閉じる</button>
      <button class="btn pri" data-act="memoSave" data-area="${a}" ${editId?`data-id="${editId}"`:''}>保存</button></div>`;
  $('#sheet').hidden = false; $('#scrim').hidden = false;
  cntRefresh();
}
function closeSheet(){ $('#sheet').hidden = true; $('#scrim').hidden = true }
// メモか数えた人数のどちらかがあれば保存。時刻は「記録する時刻」、予想（people・pct）はその時刻の値
function saveMemo(btn){
  const text = $('#memoTx').value.trim(), count = CNT.touched ? CNT.n : null;
  if(!text && count==null){ $('#memoTx').focus(); return }
  const [h,mi] = ($('#cntT').value || '').split(':').map(Number);
  const a = btn.dataset.area, k = ORDER.indexOf(a);
  const t = isFinite(h) && isFinite(mi) ? Math.max(RES.T0, Math.min(RES.T0+RES.M-1, h*60+mi)) : RES.T0+curM();
  const v = cntPred(a, t), pred = {t, people:Math.round(v), pct:Math.round(v/RES.cap[k]*100)};
  if(btn.dataset.id){ const x = MEMOS.find(x=>x.id===btn.dataset.id);
    if(x) Object.assign(x, pred, {text, count, updated:new Date().toISOString()}) }
  else MEMOS.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6), date:DATE, area:a, ...pred,
      weather:SIMC.weather, mult:SIMC.mult, text, count, created:new Date().toISOString()});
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
    <p class="note">${BASE ? `基準：${esc(BASE.label)}${baseOk() ? '' : '（日付・営業時間が違うため比べられません）'}` : '今の結果を基準にしてから、天気・入館者数・参加率などを変えると、最大値を並べて比べられます。'}</p>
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
  $('#v-forecast').innerHTML = o + '</div>';
}
const baseOk = () => BASE && RES && BASE.date===DATE && BASE.T0===RES.T0 && BASE.M===RES.M;
function setBase(){
  BASE = {date:DATE, T0:RES.T0, M:RES.M, NP:RES.NP, cnt:RES.cnt.slice(), pc:RES.pc.slice(), cap:RES.cap.slice(), spill:RES.spill,
    label:`${dateLabel(DATE)}・${wxLabel(SIMC.weather)}・入館×${SIMC.mult}`};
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
        <div class="meta">${wxLabel(x.weather)}${x.mult!==1?`・入館×${x.mult}`:''}の予想で記録</div>
        <div class="acts"><button class="btn" data-act="memoMap" data-id="${x.id}">マップで見る</button>
          <button class="btn" data-act="memoEdit" data-id="${x.id}">直す</button>
          <button class="btn danger" data-act="memoDel" data-id="${x.id}">削除</button></div></div>` }).join('')
      : `<div class="card empty">${MEMO_FILTER==='day'?'この日のメモはまだありません':'メモはまだありません'}</div>`}`;
}
function memoText(){
  return MEMOS.filter(x=>MEMO_FILTER==='all' || x.date===DATE).sort((p,q)=>p.date.localeCompare(q.date) || p.t-q.t)
    .map(x=>`【${dateLabel(x.date)} ${fmt(x.t)} ${AREAS[x.area].name}（予想${x.pct}%・${x.people}人・${wxLabel(x.weather)}）】`
      + (x.count!=null ? `\n数えた ${x.count}人` : '') + (x.text ? `\n${x.text}` : '')).join('\n\n');
}
async function memoGo(id){
  const x = MEMOS.find(x=>x.id===id); if(!x) return;
  if(x.date!==DATE) goDay(x.date);
  if(x.weather!==SIMC.weather || x.mult!==SIMC.mult){ SIMC.weather = x.weather; SIMC.mult = x.mult; simSave(); runNow() }
  showOnMap(x.area, x.t);
}

/* ---------- 設定 ---------- */
const getPath = (o, k) => k.split('.').reduce((x,p)=>x?.[p], o);
function setPath(o, k, v){ const ps = k.split('.'), last = ps.pop(); ps.reduce((x,p)=>x[p] ??= {}, o)[last] = v }
const inp = (k, opt={}) => { const v = getPath(SIMC, k);
  return `<input type="number" inputmode="decimal" data-k="${k}" ${opt.pct?'data-pct':''} value="${opt.pct ? Math.round(v*100) : v}" min="${opt.min ?? 0}" ${opt.max!=null?`max="${opt.max}"`:''} step="${opt.step ?? 1}">` };
const fld = (label, k, unit, opt) => `<div class="f"><span>${label}</span><span class="u">${inp(k,opt)}${unit}</span></div>`;
const areaSel = (k, list) => `<select data-k="${k}">${list.map(a=>`<option value="${a}" ${getPath(SIMC,k)===a?'selected':''}>${AREAS[a].name}</option>`).join('')}</select>`;
const tmIn = k => `<input type="time" data-tm="${k}" value="${fmt(getPath(SIMC,k)).padStart(5,'0')}">`;

/* ---------- 順路の編集（並べ替え・追加・外す） ---------- */
// レストランは昼食の設定で寄るので順路には入れない
const ROUTE_OK = STOP_LIST.filter(a=>a!=='R');
// 展示を見る時間の目安：順路の各立ち寄り先の 平均滞在 × 立ち寄る割合 の合計（歩く時間・ショー・昼食は含まない）
function routeSumText(){
  const r = SIMC.route, min = r.reduce((s,a)=>s+SIMC.stops[a].dwell*SIMC.stops[a].visit, 0);
  return `順路 ${r.length}か所・展示を見る時間の目安 約${Math.round(min)}分（歩く時間・ショー・昼食は含まない）`;
}
function routeEdit(act, a){
  const r = SIMC.route.slice(), i = r.indexOf(a);
  if(act==='rUp' && i>0) [r[i-1], r[i]] = [r[i], r[i-1]];
  else if(act==='rDown' && i>=0 && i<r.length-1) [r[i+1], r[i]] = [r[i], r[i+1]];
  else if(act==='rDel' && i>=0){ if(r.length<=1) return; r.splice(i,1) }
  else if(act==='rAdd' && i<0 && ROUTE_OK.includes(a)){
    // 最後がショップなら、その手前に入れる（ショップに寄ってから出口、を保つ）
    if(r.at(-1)==='L') r.splice(r.length-1, 0, a); else r.push(a);
  }
  else if(act==='rReset') r.splice(0, r.length, ...SIM_DEFAULTS.route);
  else return;
  SIMC.route = r; $('#v-settings').dataset.key = ''; simSave(); runNow();
}
const stopInputs = a => `<div class="g">
      <label>平均滞在<span>${inp(`stops.${a}.dwell`,{min:1})} 分</span></label>
      ${a==='R' ? '<label>立ち寄る<span>上の昼食</span></label>' : `<label>立ち寄る<span>${inp(`stops.${a}.visit`,{pct:1,max:100})} %</span></label>`}
      <label>1分に入れる<span>${inp(`stops.${a}.flow`,{min:1})} 人</span></label></div>`;
function routeCard(){
  const r = SIMC.route, out = ROUTE_OK.filter(a=>!r.includes(a));
  const nm = a => `${ab(STOPS[a].z)}${esc(STOPS[a].name)}${a==='S'?' <small class="muted">ショー以外の時間</small>':''}`;
  const btn = (act, a, label, aria, dis) => `<button class="btn sq" data-act="${act}" data-a="${a}" aria-label="${esc(aria)}" ${dis?'disabled':''}>${label}</button>`;
  return `<details class="card" data-card="route"><summary>順路と立ち寄り先</summary><div class="body">
      <p class="note">入館者はこの順に回ります（「立ち寄る」の割合で飛ばす人もいます）。▲▼で順番を入れ替え、「外す」で順路から抜きます。初期値は水族館の回答（近海30分→森10分→大水槽30分→かいじゅう30分→深海5分→スナメリ5分→クラゲ5分→奄美15分→水鳥5分→ショップ）。</p>
      <p class="sum" id="routeSum">${routeSumText()}</p>
      <ol class="route">${r.map((a,i)=>`<li class="ar">
        <div class="rh"><span class="no num">${i+1}</span><span class="nm">${nm(a)}</span>
          <span class="ops">${btn('rUp',a,'▲',`${STOPS[a].name}を1つ前へ`,i===0)}${btn('rDown',a,'▼',`${STOPS[a].name}を1つ後へ`,i===r.length-1)}${btn('rDel',a,'外す',`${STOPS[a].name}を順路から外す`,r.length<=1)}</span></div>
        ${stopInputs(a)}</li>`).join('')}</ol>
      ${out.length ? `<p class="note">順路に入っていない立ち寄り先（「追加」で順路に入ります。最後がショップならその手前に入ります）</p>
      ${out.map(a=>`<div class="ar"><div class="rh"><span class="nm">${nm(a)}</span><span class="ops">${btn('rAdd',a,'追加',`${STOPS[a].name}を順路に追加`)}</span></div></div>`).join('')}` : ''}
      <div class="ar"><div class="rh"><span class="nm">${nm('R')}</span><small class="muted">順路とは別に、昼食の時刻に寄る</small></div>${stopInputs('R')}</div>
      <div class="bar2"><button class="btn" data-act="rReset">順路を初期値に戻す</button></div>
    </div></details>`;
}

function renderSettings(){
  const key = DATE+'|'+KUBUN; if($('#v-settings').dataset.key===key) return;
  $('#v-settings').dataset.key = key;
  // 描き直しても、開いていたカードは開いたままにする
  const wasOpen = new Set([...document.querySelectorAll('#v-settings details[open] > summary')].map(s=>s.textContent));
  const evs = []; for(const e of simEvents()){ let g = evs.find(x=>x.name===e.name); if(!g) evs.push(g = {...e, times:[]}); g.times.push(e.st) }
  const noS = ZONES.filter(a=>a!=='S');
  const slots = tenMin();
  $('#v-settings').innerHTML = `<h2>設定<small>数字はすべて仮。このブラウザに保存</small></h2>
    <details class="card" open><summary>基本</summary><div class="body">
      ${fld('入館者数の倍率（すべての日）','mult',' 倍',{min:.1,max:3,step:.1})}
      ${fld('乱数の種（変えると別の1日になる）','seed','',{min:1})}
    </div></details>
    <details class="card" data-card="daymult"><summary>来館が増える・減る日</summary><div class="body">
      <p class="note">水族館の回答：来館は車が一番多く、福岡マラソンの日は道路が使えず目に見えて減った。こうした日を日付ごとに登録すると、その日だけ入館者数に倍率をかけます（上の「すべての日」の倍率とかけ合わせ）。</p>
      <div class="f"><span>${dateLabel(DATE)} の倍率</span><span class="u"><input type="number" inputmode="decimal" id="dmMult" min="0.1" max="3" step="0.05" value="${dayMultOf(DATE)}"> 倍</span></div>
      <div class="f col"><span>理由（例：福岡マラソン）</span><input type="text" id="dmNote" maxlength="40" value="${esc(SIMC.dayMult?.[DATE]?.note || '')}"></div>
      ${Object.keys(SIMC.dayMult||{}).length ? `<p class="note">登録した日</p>
      ${Object.entries(SIMC.dayMult).sort(([a],[b])=>a.localeCompare(b)).map(([d,o])=>`<div class="f"><span>${d.slice(0,4)}年 ${dateLabel(d)}　×${o.mult}${o.note?`　${esc(o.note)}`:''}</span>
        <span class="u"><button class="btn sq" data-act="dmGo" data-d="${d}">表示</button><button class="btn sq danger" data-act="dmDel" data-d="${d}" aria-label="${d}の倍率を消す">消す</button></span></div>`).join('')}` : ''}
    </div></details>
    <details class="card"><summary>通路を歩く</summary><div class="body">
      <p class="note">通路の長さ・幅は地図から読み取った値（水族館から狭いと聞いた所は幅を上書き）。混むほど遅くなり、上限の密度になると通路に入れず手前で止まります。</p>
      ${fld('空いているときの歩く速さ','walk.speed',' m/分',{min:10,max:90,step:5})}
      ${fld('通路に入れる上限の密度','walk.jam',' 人/㎡',{min:1,max:5,step:.5})}
    </div></details>
    <details class="card"><summary>雨の日</summary><div class="body">
      <p class="note">水族館の回答：アイランドは外なので、雨の日は屋根のある所や室内の展示に人が固まる。人の数自体は変わらず、雨の当たらない内側に寄って混む（そのため立ち寄る人は初期値100%）。</p>
      <div class="f"><span>外のエリア</span>${areaSel('rain.area', noS)}</div>
      ${fld('そのエリアに立ち寄る人','rain.visit',' %',{pct:1,max:100})}
      ${fld('目安人数（屋根の下に固まる）','rain.cap',' %',{pct:1,max:100})}
      ${fld('アイランドの通路の幅','rain.width',' %',{pct:1,max:100})}
      ${fld('室内の展示の滞在','rain.dwell',' 倍',{min:1,max:2,step:.05})}
    </div></details>
    <details class="card"><summary>ショープール</summary><div class="body">
      ${fld('席数','pool.seats',' 人',{min:1,step:50})}
      ${fld('開場（開始の何分前）','pool.open',' 分',{max:60})}
      ${fld('1分に入場できる人数','pool.admit',' 人',{min:1})}
      ${fld('入口前に並べる人数','pool.front',' 人',{step:10})}
      <div class="f"><span>並びきれない列のはみ出し先</span>${areaSel('pool.spill', noS)}</div>
      ${fld('終了後の退場にかかる時間','pool.release',' 分',{min:1})}
    </div></details>
    <details class="card"><summary>この日のショー・イベント</summary><div class="body">
      <p class="note">参加率＝館内にいる人のうち向かう割合（ショープールのショーはまだ見ていない人のうち）。向かい始め＝開始の何分前に動き出すか。</p>
      ${evs.length ? evs.map(g=>`<div class="ar"><div class="nm">${ab(STOPS[g.area].z)}${esc(g.name)} <small class="muted num">${g.times.map(fmt).join('・')}</small></div>
        <div class="g"><label>参加率<span><input type="number" inputmode="numeric" data-ev="${esc(g.name)}" data-fl="rate" value="${Math.round(g.rate*100)}" min="0" max="100"> %</span></label>
          <label>向かい始め<span><input type="number" inputmode="numeric" data-ev="${esc(g.name)}" data-fl="lead" value="${g.lead}" min="1" max="90"> 分前</span></label></div></div>`).join('')
        : '<p class="muted">この日のイベントはありません</p>'}
    </div></details>
    <details class="card"><summary>昼食（レストラン）</summary><div class="body">
      ${fld('レストランに寄る人','meal.share',' %',{pct:1,max:100})}
      <div class="f"><span>いちばん多い時刻</span><span class="u">${tmIn('meal.at')}</span></div>
      ${fld('時刻のばらつき','meal.spread',' 分',{min:5,max:120,step:5})}
    </div></details>
    ${routeCard()}
    <details class="card"><summary>エリアの目安人数</summary><div class="body">
      <p class="note">混雑の判定（目安の60%からやや混雑、90%から混雑）と入りにくさに使います。ショープールは席数。通路は密度${CORR_DEN}人/㎡のときの人数。</p>
      ${noS.map(z=>fld(`${ab(z)}${AREAS[z].name}`, `cap.${z}`, ' 人', {min:1,step:10})).join('')}
    </div></details>
    <details class="card"><summary>10分毎の入館者（仮）</summary><div class="body">
      <p class="note">時台ごとの入館者数（${getDay().kind}）を10分に分けた推計です。書き換えると、その値で計算します（倍率をかける前の人数）。</p>
      <table class="tm10"><thead><tr><th>時刻</th><th>推計</th><th>使う値</th></tr></thead><tbody>
      ${slots.map(s=>`<tr><td class="num">${fmt(s.t)}</td><td class="num muted">${s.base}</td>
        <td><input type="number" inputmode="numeric" min="0" class="${s.edited?'ed':''}" data-slot="${s.t}" value="${s.n}"></td></tr>`).join('')}
      </tbody></table>
      <div class="bar2"><button class="btn" data-act="ovClr">推計に戻す</button></div>
    </div></details>
    <div class="card" style="display:grid;gap:8px">
      <div class="bar2"><button class="btn" data-act="csv">結果をCSVで保存</button><button class="btn danger" data-act="reset">設定を初期値に戻す</button></div>
      <p class="note">CSV：10分ごとの館内・エリア別・狭い通路の最大人数、通路を移動中、待ち列。</p>
    </div>`;
  document.querySelectorAll('#v-settings details > summary').forEach(s=>{ if(wasOpen.has(s.textContent)) s.parentElement.open = true });
}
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
  if(VIEW==='settings') renderSettings();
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
    if(act==='memoMap') memoGo(b.dataset.id);
    if(act==='memoEdit'){ const x = MEMOS.find(x=>x.id===b.dataset.id); if(!x) return;
      if(x.date!==DATE) goDay(x.date); openArea(null, null, x.id) }
    if(act==='memoDel'){ const x = MEMOS.find(x=>x.id===b.dataset.id);
      if(x && confirm(`${AREAS[x.area].name}（${dateLabel(x.date)} ${fmt(x.t)}）のメモを削除しますか？\n元に戻せません。`)){
        MEMOS = MEMOS.filter(y=>y!==x); memoSave(); renderBadges(); renderMemo() } }
    if(act==='memoCopy'){ try{ await navigator.clipboard.writeText(memoText()); b.textContent = 'コピーしました' }catch(err){ b.textContent = 'コピーできませんでした' }
      setTimeout(()=>{ b.textContent = '文字でコピー' }, 1800) }
    if(act==='baseSet'){ setBase(); renderForecast() }
    if(act==='baseClr'){ BASE = null; renderForecast() }
    if(act==='csv') exportCsv();
    if(act==='cntNow'){ const d = new Date(); $('#cntT').value = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; return cntRefresh() }
    if(act==='dmGo') return goDay(b.dataset.d);
    if(act==='dmDel'){ delete SIMC.dayMult[b.dataset.d]; $('#v-settings').dataset.key = ''; simSave(); return runNow() }
    if(['rUp','rDown','rDel','rAdd','rReset'].includes(act)){
      if(act==='rReset' && !confirm('順路を初期値に戻しますか？（滞在時間などの数字はそのまま）')) return;
      return routeEdit(act, b.dataset.a) }
    if(act==='ovClr'){ delete SIM_OVER[DATE]; $('#v-settings').dataset.key = ''; simSave(); runNow() }
    if(act==='reset' && confirm('シミュレーションの設定を初期値に戻しますか？（メモは消えません）')){ simReset(); $('#v-settings').dataset.key = ''; runNow() }
  });
  document.addEventListener('change', e=>{
    const el = e.target;
    if(el.id==='dateIn') return goDay(el.value);
    if(el.id==='cntT') return cntRefresh();
    if(el.id==='dmMult' || el.id==='dmNote'){
      const v = +$('#dmMult').value, note = $('#dmNote').value.trim();
      if(!isFinite(v) || v<=0) return;
      SIMC.dayMult ??= {};
      if(v===1 && !note) delete SIMC.dayMult[DATE]; else SIMC.dayMult[DATE] = {mult:v, note};
      $('#v-settings').dataset.key = ''; simSave(); return runNow() }
    if(el.dataset.k){ let v = el.tagName==='SELECT' ? el.value : +el.value;
      if(el.tagName!=='SELECT'){ if(!isFinite(v) || el.value==='') return; if(el.dataset.pct!==undefined) v = v/100 }
      setPath(SIMC, el.dataset.k, v);
      if(el.dataset.k.startsWith('stops.') && $('#routeSum')) $('#routeSum').textContent = routeSumText();
      return changed() }
    if(el.dataset.ev){ const v = +el.value; if(!isFinite(v) || el.value==='') return;
      const o = SIMC.ev[el.dataset.ev] ??= {}; o[el.dataset.fl] = el.dataset.fl==='rate' ? v/100 : v; return changed() }
    if(el.dataset.tm){ const [h,mi] = el.value.split(':').map(Number); if(!isFinite(h) || !isFinite(mi)) return;
      setPath(SIMC, el.dataset.tm, h*60+mi); return changed() }
    if(el.dataset.slot){ const v = Math.max(0, Math.round(+el.value)); if(!isFinite(v) || el.value==='') return;
      (SIM_OVER[DATE] ??= {})[el.dataset.slot] = v; el.classList.add('ed'); changed() }
  });
  document.addEventListener('keydown', e=>{ if(e.key==='Escape' && !$('#sheet').hidden) closeSheet() });

  runNow();
  route();
});
