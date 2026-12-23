/* =========================================================
   人流シミュレーション：設定・10分毎の入館者（仮）・計算
   ・10分毎の入館者：時台ごとの入館者数（実績 or 予測）を10分に分ける（時台の合計は変えない）
       10時台・11時台は水族館の10分データ（base.js の TEN_MIN_SAMPLE）の割合、
       ほかの時台は前後の時台とつながるなだらかな形（推計・仮）
   ・入館者一人ひとりを動かす（1分を4つに分けて15秒ずつ）：
       入館（2F入口の外）→ 順路どおりに立ち寄り先を回る → ショップ → 出口
       立ち寄り先の間は、地図から読み取った通路（js/walkdata.js：長さ・幅）を歩く
   ・通路の混雑：通路にいる人数 ÷（長さ×幅）＝密度（人/㎡）。密度が上がるほど歩く速さが落ちる
       （群集歩行の速度と密度の関係。Weidmann の式）。密度が上限（初期値 3人/㎡）なら通路に入れず
       手前で止まる → 先が詰まると、その手前の通路・エリアにも人が溜まる
   ・立ち寄り先には「1分に入れる人数」があり、エリアが目安人数の80%を超えると入りにくくなる。
       入れない人は通路の端で待つ（＝通路が混む）
   ・ショープールのショー：開始◯分前に、まだショーを見ていない館内の人の◯割が向かう（歩いて行く）。
       開場（開始◯分前）から席が埋まるまで入場。入口前に並びきれない分は
       はみ出し先（初期値：近海の入口側）に並び、そのエリアの人数に数える。
       開始時に入れなかった人は諦めて順路に戻る。終了後は◯分かけて退場し、元の順路へ
   ・その他のイベント：開始◯分前から館内の◯割がそのエリアへ向かい、終了まで留まる
   ・レストラン：来館者全体の◯割（平日・休日別）が、昼（初期値 12:45 前後）にレストランへ寄る
   ・雨の日：かいじゅうアイランドは外なので、屋根の下に固まる（目安人数が下がる）。アイランドの通路も狭くなる。
       水族館の回答（2026-12-16）「人の数自体は変わらない」ので、立ち寄る人は初期値では減らさない（js/settings.js で変更可）。
       室内の展示に人が流れて滞在が少し長くなる
   ・日ごとの入館の倍率：福岡マラソンなど道路が使えず来館が減る日を、日付を指定して登録できる
   base.js・walkdata.js の後に読み込む
   ========================================================= */

/* ---------- 立ち寄り先（計算の単位）。z＝混雑を見るエリア ---------- */
const STOPS = {
  S:  {z:'S',   name:'ショープール'},
  A1a:{z:'A1a', name:'九州の近海（入口側）'},
  A1b:{z:'A1b', name:'九州の近海（奥）'},
  A2: {z:'A2',  name:'九州水の森'},
  A3: {z:'A3',  name:'外洋大水槽'},
  A5: {z:'A3',  name:'九州の深海'},
  A4: {z:'A4',  name:'かいじゅうアイランド'},
  A6: {z:'A6',  name:'スナメリ（福岡の身近なイルカ）'},
  A7: {z:'A6',  name:'九州のクラゲ'},
  A8a:{z:'A8a', name:'奄美の海と森（海）'},
  A8b:{z:'A8b', name:'奄美の海と森（森）'},
  A9: {z:'A9',  name:'うみのたね'},
  A10:{z:'A10', name:'九州の水鳥'},
  R:  {z:'R',   name:'レストラン'},
  L:  {z:'L',   name:'ショップ'},
};
const STOP_LIST = Object.keys(STOPS);
const NS = STOP_LIST.length;                    // 0〜14：立ち寄り先
const N_Q = NS, N_QX = NS+1, N_WALK = NS+2;     // ショーの待ち列／はみ出した待ち列／通路を歩いている
const NN = NS+3;                                // 館内の場所の数
const N_OUT = NN, N_PRE = NN+1;                 // 退館済み／まだ来ていない

/* ---------- 通路のつながり（js/walkdata.js から） ---------- */
const GN = [], GIDX = {};
for(const f of FLOORS) for(const [k,[x,y]] of Object.entries(WALKDATA.floors[f].nodes)){ GIDX[f+':'+k] = GN.length; GN.push({f, k, x, y}) }
const GE = [];   // {a, b, f, len(m), width(m), name, hot, rain, link, pts, cl}
for(const f of FLOORS) for(const e of WALKDATA.floors[f].edges) GE.push({...e, a:GIDX[f+':'+e.a], b:GIDX[f+':'+e.b], f, link:false});
for(const L of WALKDATA.links){ const fs = FLOORS.filter(f=>L.floors[f]);
  for(let j=1;j<fs.length;j++) GE.push({a:GIDX[fs[j-1]+':'+L.floors[fs[j-1]]], b:GIDX[fs[j]+':'+L.floors[fs[j]]], f:fs[j-1],
    len:L.len, width:L.width, name:L.name, hot:false, rain:false, link:true}) }
const GK = GN.length, NE = GE.length;
// 最短の道：NXE[u*GK+t] = u から t へ向かうとき最初に入る通路（向き付き：通路番号*2＋向き）
const NXE = (()=>{
  const D = new Float64Array(GK*GK).fill(Infinity), NX = new Int16Array(GK*GK).fill(-1);
  for(let i=0;i<GK;i++){ D[i*GK+i] = 0; NX[i*GK+i] = i }
  GE.forEach(e=>{ if(e.len<D[e.a*GK+e.b]){ D[e.a*GK+e.b] = D[e.b*GK+e.a] = e.len; NX[e.a*GK+e.b] = e.b; NX[e.b*GK+e.a] = e.a } });
  for(let k=0;k<GK;k++) for(let i=0;i<GK;i++){ const ik = D[i*GK+k]; if(ik===Infinity) continue;
    for(let j=0;j<GK;j++){ const d = ik+D[k*GK+j]; if(d<D[i*GK+j]){ D[i*GK+j] = d; NX[i*GK+j] = NX[i*GK+k] } } }
  const EID = new Int32Array(GK*GK).fill(-1);
  GE.forEach((e,j)=>{ EID[e.a*GK+e.b] = j*2; EID[e.b*GK+e.a] = j*2+1 });
  const out = new Int32Array(GK*GK).fill(-1);
  for(let u=0;u<GK;u++) for(let t=0;t<GK;t++){ const v = NX[u*GK+t]; if(v>=0 && v!==u) out[u*GK+t] = EID[u*GK+v] }
  return out;
})();
// 通路のまとまり（同じ名前の通路をひとつとして混雑を見る）→ エリアと同じように AREAS・ORDER に足す
const CORR = {}, EG = new Int16Array(NE);
GE.forEach((e,j)=>{
  let key = Object.keys(CORR).find(k=>CORR[k].name===e.name);
  if(!key){ key = 'C'+Object.keys(CORR).length; CORR[key] = {name:e.name, edges:[], f:e.f, hot:e.hot, link:e.link, rain:false, area:0} }
  const c = CORR[key]; c.edges.push(j); c.rain = c.rain || e.rain; c.area += e.len*e.width;
});
for(const [k,c] of Object.entries(CORR)){
  AREAS[k] = {n:'通', name:c.name, short:c.name, c:c.hot ? '#d0453a' : '#7a8794', corridor:true,
    focus: c.hot ? '水族館から「道が狭く、混雑すると影響がありそう」と聞いた所' : ''};
  ORDER.push(k);
}
const PIDX = Object.fromEntries(ORDER.map((a,i)=>[a,i]));
GE.forEach((e,j)=>{ EG[j] = PIDX[Object.keys(CORR).find(k=>CORR[k].edges.includes(j))] });
const CORR_DEN = 1.2;   // 通路の「目安人数」＝この密度（人/㎡）×面積。目安の60%＝0.7人/㎡から「やや混雑」

/* ---------- 初期値（すべて仮。変えるときは js/settings.js に書くか、管理者が設定画面で変える） ---------- */
// 順路と滞在時間は水族館の回答（2026-12-10）：近海30分→森10分→大水槽30分→かいじゅう30分→深海5分→スナメリ5分→クラゲ5分→奄美15分→水鳥5分
const SIM_DEFAULTS = {
  weather: 'sun', mult: 1, seed: 1,          // 天気だけは画面の上で切り替える（このブラウザに保存）
  dayMult: {},                               // 日付 → {mult, note}：その日だけの入館の倍率（例：福岡マラソンで減る日）
  route: ['A1a','A1b','A2','A3','A4','A5','A6','A7','A8a','A8b','A9','A10','L'],
  // dwell=平均滞在（分）、visit=立ち寄る割合、flow=1分に入れる人数
  stops: {
    S:  {dwell:10, visit:.1,  flow:60},    // ショーのない時間に寄る場合
    A1a:{dwell:12, visit:1,   flow:40},
    A1b:{dwell:18, visit:1,   flow:40},
    A2: {dwell:10, visit:.95, flow:30},
    A3: {dwell:30, visit:1,   flow:50},
    A4: {dwell:30, visit:.9,  flow:40},
    A5: {dwell:5,  visit:.9,  flow:30},
    A6: {dwell:5,  visit:.9,  flow:30},
    A7: {dwell:5,  visit:.95, flow:30},
    A8a:{dwell:8,  visit:.95, flow:30},
    A8b:{dwell:7,  visit:.9,  flow:30},
    A9: {dwell:8,  visit:.5,  flow:25},
    A10:{dwell:5,  visit:.8,  flow:25},
    R:  {dwell:45, visit:1,   flow:20},    // 寄る人は下の meal で決める
    L:  {dwell:20, visit:.5,  flow:30},
  },
  cap: {},                                  // エリア → 目安人数
  // レストラン：来館者全体のうち寄る割合（share＝休日、shareWd＝平日）・ピークの時刻（分）・ばらつき（分）
  // 水族館の回答（2026-12-23）：平日2割・休日3割前後、11時台後半〜13時台に集中
  meal: {share:.3, shareWd:.2, at:765, spread:45},
  // 雨の日：立ち寄り・目安人数・通路の幅の倍率、室内の滞在の倍率。
  // 立ち寄りは水族館の回答（2026-12-16「雨でも人の数自体は変わらない。内側に寄って混む」）から 100%
  rain: {area:'A4', visit:1, cap:.6, width:.6, dwell:1.15},
  // 入場は1分30〜40人、退場は全体で10〜15分（水族館の回答 2026-12-23）→ 間をとる。席数・開場・列は仮
  pool: {seats:1200, open:20, admit:35, front:150, spill:'A1a', release:12},
  walk: {speed:45, jam:3},                   // 混んでいないときの歩く速さ（m/分）、通路に入れる上限の密度（人/㎡）
  ev: {},                                   // イベントの参加率・向かい始めは evDefault（下）。変えるときは settings.js に 'ev.名前.rate' など
};
for(const z of ZONES) SIM_DEFAULTS.cap[z] = AREAS[z].cap;
// 参加率：その時に館内にいる人のうちの割合。大きなショーと大水槽のイベントは3〜4割、ほかの小さなイベントは1割前後（水族館の回答 2026-12-23、同日の訂正メール）
const evDefault = e => e.area==='S' ? {rate:.35, lead:30} : {rate:e.few ? Math.max(.02, Math.round(e.boost*150)/100) : e.area==='A3' ? .35 : .1, lead:10};

/* ---------- 保存 ---------- */
const SIM_KEY = 'flow-sim-v1';
const _ss = (()=>{ try{ return JSON.parse(localStorage.getItem(SIM_KEY)) || {} }catch(e){ return {} } })();
// 設定は 初期値 ＋ js/settings.js ＋ 管理者が保存した値（js/cloud.js）で決まる。職員が変えるのは天気・日付・時刻だけ
// 管理者が保存した値は、前に読んだものをブラウザに控えておき、つながらない所でも使う
const SHARED_KEY = 'flow-sim-shared';
try{ setShared(JSON.parse(localStorage.getItem(SHARED_KEY))?.values) }catch(e){}
let SIMC = buildConfig();
SIMC.weather = _ss.weather || _ss.cfg?.weather || SIMC.weather;
// その日の入館の倍率（全体の倍率 × 日ごとの倍率）
const dayMultOf = s => SIMC.dayMult?.[s]?.mult ?? 1;
const simMult = () => SIMC.mult*dayMultOf(DATE);
let SIM_OVER = overSetting();
// 設定値が変わったときに作り直す（天気はそのまま）
function reconfigure(){ const w = SIMC.weather; SIMC = buildConfig(); SIMC.weather = w; SIM_OVER = overSetting() }
let ST = _ss.T ?? 720;
if(_ss.date) setDay(_ss.date, _ss.kubun || null); else applyHours();
function simSave(){ try{ localStorage.setItem(SIM_KEY, JSON.stringify({weather:SIMC.weather, T:ST, date:DATE, kubun:KUBUN})) }catch(e){} }

/* ---------- 10分毎の入館者（10時台・11時台は水族館の10分データの割合、ほかは仮） ---------- */
function tenMin(){
  const g = getDay(), last = CLOSE-60, hs = [], sample = TEN_MIN_SAMPLE[kubunOf(g.type)];
  g.H.forEach((h,k)=>{
    const n = g.E[k]; if(!n) return;
    let a = Math.max(h*60, OPEN), b = Math.min((h+1)*60, last);
    if(b<=a){ b = Math.max(a, last); a = b-10 }
    hs.push({a, b, n, r:n/(b-a), w:b-a===60 ? sample[h] : null});
  });
  const out = [];
  hs.forEach((x,k)=>{
    const v0 = k ? (hs[k-1].r+x.r)/2 : x.r, v1 = k<hs.length-1 ? (x.r+hs[k+1].r)/2 : x.r;
    let w = []; const ts = [];
    for(let s=Math.floor(x.a/10)*10; s<x.b; s+=10){
      const lo = Math.max(s,x.a), hi = Math.min(s+10,x.b); if(hi<=lo) continue;
      const f = ((lo+hi)/2-x.a)/(x.b-x.a);
      w.push(Math.max(0, v0+(v1-v0)*f)*(hi-lo)); ts.push([lo,hi-lo]);
    }
    if(x.w) w = x.w;
    const sw = w.reduce((s,v)=>s+v,0) || 1, raw = w.map(v=>v/sw*x.n), fl = raw.map(Math.floor);
    let rest = x.n - fl.reduce((s,v)=>s+v,0);
    raw.map((v,j)=>[v-fl[j],j]).sort((p,q)=>q[0]-p[0]).forEach(([,j])=>{ if(rest>0){ fl[j]++; rest-- } });
    ts.forEach(([t,len],j)=>out.push({t, len, n:fl[j], base:fl[j], edited:false}));
  });
  const ov = SIM_OVER[DATE] || {};
  for(const s of out) if(ov[s.t]!=null){ s.n = ov[s.t]; s.edited = true }
  return out;
}

/* ---------- その日のイベント ---------- */
function simEvents(){
  const list = [];
  for(const {e,times} of todayEvents()) for(const st of times){
    const p = Object.assign(evDefault(e), evSetting(e.name));
    list.push({name:e.name, area:e.area, st, dur:e.dur, main:e.area==='S', rate:p.rate, lead:p.lead});
  }
  return list.sort((a,b)=>a.st-b.st);
}
const simRain = () => SIMC.weather==='rain';
// 通路の面積（㎡。雨の日は対象の通路が狭くなる）
const edgeArea = j => { const e = GE[j]; return Math.max(2, e.len*e.width*(simRain() && e.rain ? SIMC.rain.width : 1)) };
// 目安人数：エリア（ショープールは席数）＋通路（密度 CORR_DEN のときの人数）
const simCaps = () => ORDER.map(a => {
  if(a==='S') return SIMC.pool.seats;
  if(CORR[a]) return CORR_DEN*CORR[a].edges.reduce((s,j)=>s+edgeArea(j), 0);
  return SIMC.cap[a]*(simRain() && a===SIMC.rain.area ? SIMC.rain.cap : 1);
});

/* ---------- 乱数 ---------- */
function rng32(seed){ let a = (seed*2654435761)>>>0 || 1;
  return ()=>{ a = a+0x6D2B79F5|0; let t = Math.imul(a^a>>>15, 1|a); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296 } }

/* ---------- シミュレーション本体 ---------- */
// 結果：pos[分*N+人] = 場所（下位5ビット）＋32:進めず止まっている ＋64:ショー・イベントに向かっている
//       cnt[分*NN+場所]、pc[分*NP+エリア・通路] = 人数、ec[分*NE+通路] = 通路の人数
//       ログ（人ごとの動き）：場所に入った時刻・通路に入った時刻と端に着いた時刻 → 表示（walk.js）で使う
const K_SUB = 4;   // 1分を何回に分けて歩かせるか
const MEAL_END = 870;   // 昼食に向かうのはこの時刻まで（14:30）
const SQUEEZE = 2; // 止まって◯分たつと、混んでいても少しずつ押し入る（向かい合って動けなくなるのを防ぐ）
function simulate(){
  const C = SIMC, R = rng32(C.seed), rain = simRain();
  const sidx = Object.fromEntries(STOP_LIST.map((a,i)=>[a,i])), S = sidx.S, RS = sidx.R;
  const NP = ORDER.length, zOf = STOP_LIST.map(a=>PIDX[STOPS[a].z]);
  const spill = PIDX[C.pool.spill] ?? PIDX.A1a;
  const cap = simCaps();
  const sc = STOP_LIST.map(a=>C.stops[a]);
  const flow = sc.map(s=>s.flow);
  const dwell = STOP_LIST.map((a,k)=>sc[k].dwell*(rain && STOPS[a].z!==C.rain.area && a!=='S' && a!=='R' ? C.rain.dwell : 1));
  const visit = STOP_LIST.map((a,k)=>sc[k].visit*(rain && STOPS[a].z===C.rain.area ? C.rain.visit : 1));
  const route = C.route.map(a=>sidx[a]).filter(x=>x!==undefined);
  const anc = STOP_LIST.map(a=>{ const s = WALKDATA.stops[a]; return GIDX[s.f+':'+s.anchor] });
  const G_INX = GIDX['2F:inx'], G_OUT = GIDX['2F:outx'], G_HALL = anc[S];
  const area = GE.map((_,j)=>edgeArea(j)), elen = GE.map(e=>e.len);
  const v0 = C.walk.speed, jam = C.walk.jam;

  // 入館者（10分の中では均等にばらす）
  const slots = tenMin(), arr = [];
  const mult = simMult();
  for(const s of slots){ const x = s.n*mult; let n = Math.floor(x); if(R()<x-n) n++;
    for(let k=0;k<n;k++) arr.push(s.t+Math.floor(R()*s.len)) }
  arr.sort((a,b)=>a-b);
  const N = arr.length, T0 = OPEN, M = CLOSE-OPEN, lastCall = CLOSE-20;
  const gauss = () => Math.sqrt(-2*Math.log(R()||1e-9))*Math.cos(2*Math.PI*R());
  const mealT = new Float64Array(N);
  // 昼に間に合わない人（遅く来た人）は寄れないので、間に合う人の中から「来館者全体の◯割」になるように選ぶ（夜間営業の夜の来館は数えない）
  const share = kubunOf(getDay().type)==='平日' ? C.meal.shareWd : C.meal.share, mealBy = MEAL_END-60;
  const mealP = Math.min(1, share*arr.filter(a=>a<1020).length/Math.max(1, arr.filter(a=>a<=mealBy).length));
  for(let i=0;i<N;i++) mealT[i] = arr[i]<=mealBy && R()<mealP ? Math.max(arr[i]+40, C.meal.at+gauss()*C.meal.spread) : Infinity;

  const node = new Uint8Array(N).fill(N_PRE), ri = new Uint8Array(N), until = new Int32Array(N), ev = new Uint8Array(N),
        evi = new Int16Array(N).fill(-1), dep = new Float64Array(N), seen = new Uint8Array(N), blk = new Uint8Array(N),
        joinT = new Int32Array(N), ate = new Uint8Array(N), mv = new Uint8Array(N), sub0 = new Uint8Array(N),
        we = new Int32Array(N).fill(-1), stl = new Float64Array(N), wu = new Int16Array(N), wx = new Float64Array(N), wt = new Int16Array(N), wd = new Int16Array(N);
  // ev：0=通常 1=ショーに行くと決めた 2=待ち列 3=着席 4=イベントに行くと決めた 5=イベントへ移動中・参加中
  const pos = new Uint8Array(M*N).fill(N_PRE), cnt = new Int32Array(M*NN), blocked = new Int32Array(M*NN);
  const pc = new Float32Array(M*NP), ec = new Uint16Array(M*NE), eb = new Uint16Array(M*NE), qrank = new Uint16Array(M*N);
  const ecnt = new Int32Array(NE), vel = new Float64Array(NE), zc = new Int32Array(NP), acc = new Float64Array(NS);
  const TL = Array.from({length:N}, ()=>[]);    // 人ごとの動き：[場所 or -(通路+1), 入った時刻, 端に着いた時刻]（T0 からの分）
  const EVS = simEvents().map(e => Object.assign(e, {ai:sidx[e.area], trig:Math.max(T0, e.st-e.lead),
    queue:[], qh:0, seats:[], rp:0, deciders:0, gaveUp:0, waitSum:0, waitMax:0, qMax:0, qMaxAt:e.st, spillMax:0}));
  const SG = .35;
  const dw = a => Math.max(1, Math.round(dwell[a]*Math.exp(SG*gauss()-SG*SG/2)));
  let t = T0, qx = 0;

  const nextStop = i => {
    if(t>=lastCall) return N_OUT;
    if(!ate[i] && t>=mealT[i] && t<MEAL_END){ ate[i] = 1; return RS }
    while(ri[i]<route.length){ const a = route[ri[i]++];
      if(a===S && seen[i]) continue;
      if(R()<visit[a]) return a }
    if(!ate[i] && mealT[i]<Infinity && t>=660 && t<MEAL_END){ ate[i] = 1; return RS }   // 早く回り終えた人は、帰る前に寄る
    return N_OUT;
  };
  const goTo = (i, d) => {
    wd[i] = d; wt[i] = d===N_OUT ? G_OUT : d===N_Q ? G_HALL : anc[d];
    if(node[i]<NS){ mv[i] = 1; we[i] = -1; wu[i] = anc[node[i]] }
  };
  const leaveCur = i => {
    if(we[i]>=0){ ecnt[we[i]>>1]--; we[i] = -1 }
    else if(node[i]<NS) zc[zOf[node[i]]]--;
    mv[i] = 0;
  };
  const log = (i, code, T) => TL[i].push(code, T, T);
  // 通路の端 u から次の通路に入る（混んでいれば入れない）
  const enter = (i, u, T) => {
    const de = NXE[u*GK+wt[i]];
    if(de<0) return false;
    const j = de>>1;
    // 上限の密度なら入れない。エリアから出る人は少し詰めて入れる。待ちが長いと押し入る（上限の1.5倍まで）
    const lim = jam*(node[i]<NS ? 1.25 : 1), d = (ecnt[j]+1)/area[j];
    if(ecnt[j]>0 && d>lim && !(blk[i] && T-stl[i]>=SQUEEZE && d<=jam*1.5)) return false;
    leaveCur(i);
    ecnt[j]++; we[i] = de; wx[i] = 0; blk[i] = 0; node[i] = N_WALK; log(i, -(de+1), T);
    return true;
  };
  // 行き先の通路の点に着いた：0=入れず待つ 1=着いた 2=行き先が変わったので歩き続ける
  const arrive = (i, T) => {
    const d = wd[i];
    if(d===N_OUT){ leaveCur(i); node[i] = N_OUT; log(i, N_OUT, T); return 1 }
    if(d===N_Q){
      const e = EVS[evi[i]];
      if(ev[i]!==1 || t>=e.st){ ev[i] = 0; seen[i] = 1; goTo(i, nextStop(i)); return 2 }   // ショーに間に合わなかった
      leaveCur(i); ev[i] = 2; e.queue.push(i); joinT[i] = t; node[i] = N_Q; log(i, N_Q, T); return 1;
    }
    if(acc[d]<1 && !(blk[i] && T-stl[i]>=SQUEEZE)) return 0;
    acc[d]--; leaveCur(i); node[i] = d; zc[zOf[d]]++; blk[i] = 0;
    until[i] = (ev[i]===5 && EVS[evi[i]].ai===d) ? EVS[evi[i]].st+EVS[evi[i]].dur : t+dw(d);
    log(i, d, T); return 1;
  };
  const stop = (i, T) => { if(!blk[i]){ blk[i] = 1; stl[i] = T } };
  // 人 i を rem 分だけ動かす（T：今の時刻）
  const step = (i, T, rem) => {
    for(let g=0; g<40; g++){
      const e = we[i]; let u;
      if(e>=0){
        const j = e>>1, L = elen[j];
        if(wx[i]<L){
          const v = vel[j], d = v*rem;
          if(wx[i]+d<L){ wx[i] += d; return }
          const used = (L-wx[i])/v; rem -= used; T += used; wx[i] = L;
          const tl = TL[i]; tl[tl.length-1] = T;   // 通路の端に着いた時刻
        }
        u = (e&1) ? GE[j].a : GE[j].b;
      } else u = wu[i];
      if(u===wt[i]){ const r = arrive(i, T); if(r===0){ stop(i, T); return } if(r===1) return; continue }
      if(!enter(i, u, T)){ stop(i, T); return }
    }
  };
  let ap = 0;
  const movers = [];

  for(let m=0;m<M;m++){
    t = T0+m;
    // 入館：入口の外から歩き始める
    while(ap<N && arr[ap]<=t){ const i = ap++; node[i] = N_WALK; we[i] = -1; wu[i] = G_INX; sub0[i] = Math.floor(R()*K_SUB); goTo(i, nextStop(i)) }

    // イベントの呼びかけ
    for(let k=0;k<EVS.length;k++){ const e = EVS[k]; if(t!==e.trig) continue;
      const span = Math.max(1, e.st-5-t);
      if(t>=lastCall) continue;
      // もう見た人・ほかのイベントに向かう人は来ないので、残りの人の中から「館内の◯割」になるように選ぶ
      const can = i => node[i]<NN && node[i]!==N_Q && node[i]!==N_QX && ev[i]===0 && !(e.main && seen[i]);
      let inN = 0, canN = 0; for(let i=0;i<ap;i++) if(node[i]<NN){ inN++; if(can(i)) canN++ }
      const p = Math.min(1, e.rate*inN/Math.max(1, canN));
      for(let i=0;i<ap;i++){ if(!can(i)) continue;
        if(R()<p){ ev[i] = e.main ? 1 : 4; evi[i] = k; dep[i] = t+Math.floor(R()*span); e.deciders++ } } }

    // ショープール
    for(const e of EVS){ if(!e.main) continue;
      if(t>=e.st-C.pool.open && t<e.st){
        let k = Math.min(C.pool.admit, C.pool.seats-e.seats.length);
        while(k>0 && e.qh<e.queue.length){ const i = e.queue[e.qh++]; k--;
          node[i] = S; zc[zOf[S]]++; ev[i] = 3; e.seats.push(i); log(i, S, m);
          const w = t-joinT[i]; e.waitSum += w; if(w>e.waitMax) e.waitMax = w }
      }
      if(t===e.st) while(e.qh<e.queue.length){ const i = e.queue[e.qh++];   // 入れなかった人は諦めて順路へ
        ev[i] = 0; seen[i] = 1; node[i] = N_WALK; we[i] = -1; wu[i] = G_HALL; goTo(i, nextStop(i)); e.gaveUp++ }
      if(t>=e.st+e.dur && e.rp<e.seats.length){
        const k = Math.ceil(e.seats.length/Math.max(1, C.pool.release));
        for(let j=0;j<k && e.rp<e.seats.length;j++){ const i = e.seats[e.rp++];
          if(node[i]!==S) continue;
          ev[i] = 0; seen[i] = 1; goTo(i, nextStop(i)) }
      }
    }

    // 次に行く所を決める
    for(let i=0;i<ap;i++){
      const n = node[i]; if(n>=NN) continue;
      let s = ev[i];
      if(s===1 && dep[i]<=t){ dep[i] = Infinity; goTo(i, N_Q); continue }
      if(s===2 || s===3) continue;
      if(s===4 && dep[i]<=t){ dep[i] = Infinity; ev[i] = s = 5; const e = EVS[evi[i]];
        if(n===e.ai){ until[i] = Math.max(until[i], e.st+e.dur); mv[i] = 0 } else goTo(i, e.ai); continue }
      if(s===5){ const e = EVS[evi[i]];
        if(n!==e.ai && wd[i]===e.ai && t>e.st+e.dur){ ev[i] = 0; goTo(i, nextStop(i)); continue } }
      if(n<NS && !mv[i] && until[i]<=t){ if(s===5) ev[i] = 0; goTo(i, nextStop(i)) }
    }

    // 歩く（15秒ずつ）
    movers.length = 0;
    for(let i=0;i<ap;i++) if(node[i]===N_WALK || (node[i]<NS && mv[i])) movers.push(i);
    for(let s=0;s<K_SUB;s++){
      for(let j=0;j<NE;j++){ const r = ecnt[j]/area[j];
        vel[j] = v0*(r<=.05 ? 1 : Math.max(.06, 1-Math.exp(-1.913*(1/r-1/5.4)))) }
      for(let d=0;d<NS;d++){ const z = zOf[d], r = (zc[z]+(z===spill ? qx : 0))/cap[z];
        const f = r<.8 ? 1 : Math.max(.05, 1-(r-.8)*1.8), add = flow[d]*f/K_SUB;
        acc[d] = Math.min(acc[d]+add, add+1) }
      const Ts = m+s/K_SUB;
      for(const i of movers){
        if(node[i]===N_WALK && we[i]<0 && wu[i]===G_INX && m===arr[i]-T0 && s<sub0[i]) continue;
        if(node[i]===N_WALK || (node[i]<NS && mv[i])) step(i, Ts, 1/K_SUB);
      }
    }

    // 待ち列の場所と並び順
    const base = m*N;
    qx = 0;
    for(const e of EVS){ if(!e.main) continue;
      const q = e.queue.length-e.qh; if(q<=0) continue;
      for(let j=e.qh;j<e.queue.length;j++){ const i = e.queue[j], r = j-e.qh;
        node[i] = r<C.pool.front ? N_Q : N_QX; qrank[base+i] = Math.min(65535, r); if(r>=C.pool.front) qx++ }
      if(q>e.qMax){ e.qMax = q; e.qMaxAt = t }
      e.spillMax = Math.max(e.spillMax, q-C.pool.front);
    }

    // 記録（閉館3分前に全員退館）
    const row = m*NN, closing = t>=CLOSE-3;
    for(let i=0;i<ap;i++){ let n = node[i];
      if(closing && n<NN){ node[i] = n = N_OUT; log(i, N_OUT, m); we[i] = -1 }
      if(n<NN){ cnt[row+n]++; if(blk[i]){ blocked[row+n]++; if(we[i]>=0) eb[m*NE+(we[i]>>1)]++ }
        const go = ev[i]===2 || ev[i]===3 || ev[i]===5 || (ev[i]===1 && dep[i]===Infinity);
        pos[base+i] = n | (blk[i] ? 32 : 0) | (go ? 64 : 0) }
      else pos[base+i] = n }
    if(closing){ ecnt.fill(0); zc.fill(0) }
    for(let j=0;j<NE;j++) ec[m*NE+j] = ecnt[j];
    const pr = m*NP;
    for(let k=0;k<NS;k++) pc[pr+zOf[k]] += cnt[row+k];
    pc[pr+spill] += cnt[row+N_QX];
    for(let j=0;j<NE;j++) pc[pr+EG[j]] += ecnt[j];
  }

  // 動きのログを詰める
  const segStart = new Int32Array(N+1); let tot = 0;
  for(let i=0;i<N;i++){ segStart[i] = tot; tot += TL[i].length/3 }
  segStart[N] = tot;
  const segCode = new Int16Array(tot), segT0 = new Float32Array(tot), segT1 = new Float32Array(tot);
  for(let i=0, w=0;i<N;i++){ const L = TL[i]; for(let k=0;k<L.length;k+=3,w++){ segCode[w] = L[k]; segT0[w] = L[k+1]; segT1[w] = L[k+2] } }
  return {N, M, T0, NP, pos, qrank, cnt, blocked, pc, ec, eb, cap, spill, EVS, slots, area, segStart, segCode, segT0, segT1};
}

/* ---------- 結果の読み取り ---------- */
const areaCnt = (res, m, k) => res.pc[m*res.NP+k];
const inside  = (res, m) => { let s = 0; for(let k=0;k<NN;k++) s += res.cnt[m*NN+k]; return s };
const queueLen = (res, m) => res.cnt[m*NN+N_Q] + res.cnt[m*NN+N_QX];
const walking = (res, m) => res.cnt[m*NN+N_WALK];
// 通路の密度（人/㎡）
const corrDen = (res, m, k) => areaCnt(res,m,k)/(res.cap[k]/CORR_DEN);
// 止まっている人（エリアから出られない・通路で先に進めない）
function stuckIn(res, m, k){
  const a = ORDER[k];
  if(CORR[a]) return CORR[a].edges.reduce((s,j)=>s+res.eb[m*NE+j], 0);
  let s = 0; STOP_LIST.forEach((b,d)=>{ if(STOPS[b].z===a) s += res.blocked[m*NN+d] }); return s;
}

// 混雑の予想：目安の90%以上が3分以上続く時間帯を、エリア・通路ごとにまとめて原因を推定する
function simWarnings(res){
  const {M, T0, cap, spill, EVS, NP} = res, out = [];
  const rain = simRain();
  for(let k=0;k<NP;k++){
    let run = null;
    const flush = () => { if(run && run.b-run.a>=3) out.push(run); run = null };
    for(let m=0;m<M;m++){
      const v = areaCnt(res,m,k), r = v/cap[k];
      if(r>=.9){
        if(!run || m-run.b>5){ flush(); run = {k, a:m, b:m, pk:0, pkM:m, pkN:0, spill:0, blk:0} }
        run.b = m; if(r>run.pk){ run.pk = r; run.pkM = m; run.pkN = v }
        if(k===spill) run.spill = Math.max(run.spill, res.cnt[m*NN+N_QX]);
        run.blk = Math.max(run.blk, stuckIn(res,m,k));
      }
    }
    flush();
  }
  for(const w of out){
    const why = [], a = ORDER[w.k], t0 = T0+w.a, t1 = T0+w.b, c = CORR[a];
    if(w.spill>0) why.push(`ショープールの待ち列がはみ出し（最大${num(w.spill)}人）`);
    if(rain && (a===SIMC.rain.area || (c && c.rain))) why.push(c ? '雨で通路が狭い' : '雨で屋根の下に人が固まる');
    if(c && c.hot) why.push('もともと狭い通路');
    for(const e of EVS) if(STOPS[e.area].z===a && e.st+e.dur+15>=t0 && e.st-e.lead<=t1) why.push(e.main ? `${e.name}（${fmt(e.st)}）の観客` : `${e.name}（${fmt(e.st)}）`);
    if(a!=='S') for(const e of EVS) if(e.main && t0<=e.st+e.dur+30 && t1>=e.st-e.lead) { why.push(t1<e.st ? `${fmt(e.st)}のショーへ向かう人` : `${fmt(e.st)}のショー後の人の波`); break }
    if(w.blk>=10) why.push(c ? `先が混んで進めず滞留（最大${num(w.blk)}人）` : `出る先の通路が混んで出られない（最大${num(w.blk)}人）`);
    if(!why.length) why.push('入館のピーク');
    w.why = [...new Set(why)];
  }
  return out.sort((x,y)=>x.a-y.a || y.pk-x.pk);
}
