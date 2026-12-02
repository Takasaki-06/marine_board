/* =========================================================
   共通：設定・推定モデル・保存・ヘッダー
   index.html（混雑マップ）と staff.html（人員配置）の両方で読み込む
   入館者数は js/data-visitors.js（Excel から自動生成）を使う
   ========================================================= */

/* ---------- 営業時間（日付で変わる。分で持つ） ---------- */
// 上から順に、最初に当てはまった期間を使う。公式の営業時間が出ている期間だけを年付きで書く
// 出典：https://marine-world.jp/show_schedule/ の各日程ページ（2026-12-02 時点）
const HOURS = [
  {from:'2026-12-24', to:'2026-12-25', open:600, close:1260},   // クリスマスナイト 10:00〜21:00
  {from:'2026-12-01', to:'2027-01-11', open:600, close:1020},   // 冬 10:00〜17:00
  {from:'2026-10-01', to:'2026-11-30', open:570, close:1050},   // 秋 9:30〜17:30
];
const HOURS_DEFAULT = {open:570, close:1050};                   // 上以外（過去の実績データの期間を含む）9:30〜17:30
const hoursOf = s => HOURS.find(h=>s>=h.from && s<=h.to) || HOURS_DEFAULT;
// OPEN/CLOSE/SLOT_HOURS は表示中の日（DATE）に合わせて applyHours() で入れ替える
let OPEN = 570, CLOSE = 1050;
let SLOT_HOURS = [9,10,11,12,13,14,15,16,17];   // 人員配置の時間帯（例：9:30〜17:30 なら 9時台〜17時台）
function applyHours(){
  ({open:OPEN, close:CLOSE} = hoursOf(DATE));
  SLOT_HOURS = []; for(let h=Math.floor(OPEN/60); h*60<CLOSE; h++) SLOT_HOURS.push(h);
  if(typeof T!=='undefined') T = Math.max(OPEN, Math.min(CLOSE-10, T));
}

/* ---------- エリア（w=基本の配分比率、cap=快適に過ごせる目安人数：どちらも仮定） ---------- */
const AREAS = {
  S:  {n:'S', name:'ショープール',         short:'ショー',   c:'#c8553d', w:.10, cap:600},
  A1: {n:'1', name:'九州の近海',           short:'近海',     c:'#1478b4', w:.14, cap:300},
  A2: {n:'2', name:'九州水の森',           short:'水の森',   c:'#2a6b5a', w:.06, cap:150},
  A3: {n:'3', name:'外洋大水槽',           short:'大水槽',   c:'#b07810', w:.18, cap:400},
  A4: {n:'4', name:'かいじゅうアイランド',   short:'アイランド', c:'#a34a78', w:.14, cap:350},
  A5: {n:'5', name:'九州の深海',           short:'深海',     c:'#5a4a8a', w:.05, cap:120},
  A6: {n:'6', name:'福岡の身近なイルカ',     short:'イルカ',   c:'#1d3f7a', w:.06, cap:150},
  A7: {n:'7', name:'九州のクラゲ',         short:'クラゲ',   c:'#1a8a96', w:.09, cap:220},
  A8: {n:'8', name:'奄美の海と森',         short:'奄美',     c:'#b4501c', w:.07, cap:180},
  A9: {n:'9', name:'うみのたね',           short:'うみのたね', c:'#2a7fb0', w:.06, cap:150},
  A10:{n:'10',name:'九州の水鳥',           short:'水鳥',     c:'#4f7f4a', w:.03, cap:80},
};
const ORDER = ['S','A1','A2','A3','A4','A5','A6','A7','A8','A9','A10'];
const LV = ['通常','やや混雑','混雑'];

/* ---------- 初期値（仮） ---------- */
const DEFAULTS = {
  dwell: 120,      // 平均滞在時間（分）
  perStaff: 100,   // スタッフ1人で見られる来館者数
  nightRate: .3,   // 夜間営業日の夜の来館（日中の予測合計に対する割合）。過去データがないための仮定
  plan: 'p80',     // 予測日の必要人数をどの水準で計算するか：p50=予測どおり / p80=10日に8日足りる / p90=10日に9日足りる
  // イベントは日付で時刻が変わる。sched の上から順に、最初に当てはまった期間の times を使う
  //   from/to … 'MM-DD'（from>to なら年をまたぐ）
  //   days … 'all'=毎日 / '土日祝' / '平日'=土日祝以外 / '休日'=土日祝＋冬休み(12/24〜1/6)は毎日
  //   times が空の期間は「その日はなし」（下の期間に進まない）
  // ショーの時刻は https://marine-world.jp/show_schedule/ （2026-12-02 時点。10/1〜1/11 分のみ掲載）
  //   12/24・25 はクリスマスナイト（〜21:00）、12/26〜1/4 は曜日に関係なく土日祝②の時刻
  // 体験の時刻は https://marine-world.jp/walletpass/taiken/ （2026-12-02 時点）による
  eventsVer: 3,    // イベントの初期値を変えたら上げる（古い保存設定を捨てる）
  events: [
    {name:'イルカ・アシカショー', area:'S', dur:30, boost:.35, minStaff:4,     // ショープール
      sched:[{from:'12-01', to:'01-11', days:'all',  times:[690,810,900]},
             {from:'10-01', to:'11-30', days:'平日', times:[660,810,930]},
             {from:'10-01', to:'11-30', days:'土日祝', times:[660,750,840,930]},
             {from:'01-01', to:'12-31', days:'all',  times:[630,720,840,960]}]},   // 掲載期間外は仮
    {name:'イルカショー（クリスマスナイト）', area:'S', dur:20, boost:.35, minStaff:4,
      sched:[{from:'12-24', to:'12-25', days:'all', times:[1020,1140]}]},
    {name:'音と光のイワシショー', area:'A3', dur:10, boost:.05, minStaff:0,    // クリスマスナイト・外洋大水槽
      sched:[{from:'12-24', to:'12-25', days:'all', times:[1080,1185]}]},
    {name:'外洋大水槽ショー', area:'A3', dur:10, boost:.05, minStaff:0,        // いわしのじかん／もぐもぐタイム／イワシタイフーン
      sched:[{from:'12-01', to:'01-11', days:'all',  times:[675,780,870]},
             {from:'10-01', to:'11-30', days:'平日', times:[705,780,900]},
             {from:'10-01', to:'11-30', days:'土日祝', times:[675,765,855]}]},
    {name:'GOGOアザラシ', area:'A4', dur:10, boost:.04, minStaff:1,           // アイランドステージ
      sched:[{from:'12-01', to:'01-11', days:'all', times:[650]},
             {from:'10-01', to:'11-30', days:'all', times:[640]}]},
    {name:'ペンギンパレード', area:'A4', dur:10, boost:.06, minStaff:2,
      sched:[{from:'12-01', to:'01-11', days:'all',  times:[765]},
             {from:'10-01', to:'11-30', days:'平日', times:[740]},
             {from:'10-01', to:'11-30', days:'土日祝', times:[710]}]},
    {name:'アイランドトーク', area:'A4', dur:10, boost:.03, minStaff:1,         // イルカプール
      sched:[{from:'12-24', to:'01-04', days:'all',  times:[885]},
             {from:'12-01', to:'01-11', days:'平日', times:[750]},
             {from:'12-01', to:'01-11', days:'土日祝', times:[885]},
             {from:'10-01', to:'11-30', days:'平日', times:[760]},
             {from:'10-01', to:'11-30', days:'土日祝', times:[900]}]},
    {name:'スナメリトーク', area:'A6', dur:10, boost:.03, minStaff:1,           // 1階スナメリプール・平日のみ
      sched:[{from:'12-24', to:'01-04', days:'all',  times:[]},
             {from:'12-01', to:'01-11', days:'平日', times:[850]},
             {from:'10-01', to:'11-30', days:'平日', times:[870]}]},
    {name:'おやすみペンギン', area:'A4', dur:5, boost:.02, minStaff:1,
      sched:[{from:'12-01', to:'01-11', days:'all', times:[940]},
             {from:'10-01', to:'11-30', days:'all', times:[970]}]},
    {name:'エサやり体験「パクパクイルカ」', area:'A4', dur:15, boost:.04, minStaff:2,   // イルカプール・1皿1,000円
      sched:[{from:'10-01', to:'11-30', days:'休日', times:[750]},
             {from:'12-01', to:'01-11', days:'休日', times:[800]}]},
    {name:'ドキドキサメタッチ', area:'A3', dur:30, boost:.02, minStaff:1,       // バックヤード・各回10名
      sched:[{from:'11-01', to:'02-29', days:'休日', times:[630,810]}]},
    {name:'貸切バックヤードツアー', area:'A3', dur:30, boost:.01, minStaff:1,   // 1回1組（1〜5名）
      sched:[{from:'11-01', to:'02-29', days:'休日', times:[690,930]}]},
    {name:'アザラシと記念写真', area:'A4', dur:15, boost:.03, minStaff:1,       // うみなかキューブ・所要時間は仮
      sched:[{from:'12-24', to:'12-25', days:'all',   times:[910]},
             {from:'11-01', to:'01-11', days:'土日祝', times:[840]}]},
  ],
  // 時間帯別の配置人数（9時台〜20時台。18〜20時台は夜間営業の日だけ使う）。先方から提供される値に置き換える
  staffing: {
    '平日':[12,16,16,16,16,16,16,13,10,10,10,10],
    '休日':[14,22,24,24,24,24,20,16,12,12,12,12],
  },
};

/* ---------- 保存（2ページで共有） ---------- */
const KEY = 'marine-board-v3';
const _s = (()=>{ try{ return JSON.parse(localStorage.getItem(KEY)) || {} }catch(e){ return {} } })();
// イベントの初期値が変わった（eventsVer が違う）ときは、保存されたイベント設定を捨てて初期値を使う
if(_s.cfg && _s.cfg.eventsVer !== DEFAULTS.eventsVer){ delete _s.cfg.events; delete _s.cfg.eventsVer }
let CFG   = Object.assign(structuredClone(DEFAULTS), _s.cfg || {});
let DATE  = _s.date  || todayStr();
let KUBUN = _s.dtype || null;          // 予測日の日の種類を手動で変えたとき（'平日'/'冬休み'/'土'/'日'/'祝日'/'特別'）
let T     = _s.T ?? 720;
let FLOOR = _s.floor || '2F';
applyHours();
function save(){ try{ localStorage.setItem(KEY, JSON.stringify({cfg:CFG,date:DATE,dtype:KUBUN,T,floor:FLOOR})) }catch(e){} }
function resetCfg(){ CFG = structuredClone(DEFAULTS); save() }

/* ---------- 日付 ---------- */
function todayStr(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const WD = ['日','月','火','水','木','金','土'];
const dateObj = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d) };
function addDays(s,n){ const d=dateObj(s); d.setDate(d.getDate()+n); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const dateLabel = s => { const d=dateObj(s); return `${d.getMonth()+1}/${d.getDate()}(${WD[d.getDay()]})` };

/* ---------- 予測の入館者を、その日の入館できる時間（開館〜閉館1時間前）に寄せる ---------- */
// 学習データは 9:30 開館・16時台まで入館の年。開館が遅い日は開館前の分を最初の時台へ、
// 入館締切が早い日は締切後の分を最後の時台へ移す（合計は変えない）。夜間営業の夜の来館はデータがないので足さない
function fitToHours(E){
  const lastEntry = CLOSE-60, out = E.slice();
  const ok = VISITOR_HOURS.map(h => (h+1)*60>OPEN && h*60<lastEntry);
  const first = ok.indexOf(true), last = ok.lastIndexOf(true);
  if(first<0) return out;
  VISITOR_HOURS.forEach((h,i)=>{ if(ok[i]) return; const j = i<first ? first : last; out[j]+=out[i]; out[i]=0 });
  return out;
}

/* ---------- その日の時間帯別入館者数（実績 or 予測） ---------- */
const BY_DATE = Object.fromEntries(VISITORS.map(r=>[r[0], r]));
let _dayCache = null;
// 夜間営業日の夜（17時台〜入館締切）の来館：過去データがないので仮定。
// 日中の予測合計 × CFG.nightRate を、早い時台ほど多く配る（3時台なら 3:2:1）
function nightEntries(dayTotal){
  const hs = []; for(let h=17; h*60<CLOSE-60; h++) if(!VISITOR_HOURS.includes(h)) hs.push(h);
  if(!hs.length || !CFG.nightRate) return {H:[], E:[]};
  const w = hs.map((_,i)=>hs.length-i), ws = w.reduce((a,b)=>a+b,0);
  return {H:hs, E:w.map(x=>Math.round(dayTotal*CFG.nightRate*x/ws))};
}
function getDay(){
  const key = DATE+'|'+KUBUN+'|'+CFG.plan+'|'+CFG.nightRate;
  if(_dayCache && _dayCache.key===key) return _dayCache;
  let res;
  const rec = BY_DATE[DATE], m = +DATE.slice(5,7);
  if(rec){
    const t = dayType(DATE);
    res = {kind:'実績', type:t, kubun:kubunOf(t), H:VISITOR_HOURS, E:rec[2], basis:'入館ゲートの記録', scale:1};
  } else {
    const t = KUBUN || dayType(DATE), c = calibration();
    const Ed = fitToHours(predictHours(MODEL, m, t)).map(Math.round);
    const nt = nightEntries(Ed.reduce((a,b)=>a+b,0));
    const E = [...Ed, ...nt.E], tot = E.reduce((a,b)=>a+b,0);
    const nTot = nt.E.reduce((a,b)=>a+b,0);
    res = {kind:'予測', type:t, kubun:kubunOf(t), H:[...VISITOR_HOURS, ...nt.H], E, night:nTot, lo:tot*c.p10, hi:tot*c.p90, scale:c[CFG.plan],
      basis:`${m}月の平日平均 ${num(MODEL.base[m])}人 × ${DAY_TYPE_LABEL[t]}の係数 ${MODEL.factor[t].toFixed(2)}`
        + (nTot ? `＋夜間 ${num(nTot)}人（仮定：日中の${Math.round(CFG.nightRate*100)}%）` : '')};
  }
  res.key = key; res.total = res.E.reduce((a,b)=>a+b,0);
  return _dayCache = res;
}
const invalidate = ()=>{ _dayCache=null; _peakCache=null; _evCache=null };

/* ---------- その日のイベント時刻 ---------- */
const WINTER = ['12-24','01-06'];
const inMD = (md,from,to) => from<=to ? (md>=from && md<=to) : (md>=from || md<=to);
const DAYS_LABEL = {all:'毎日', 土日祝:'土日祝', 平日:'平日', 休日:'土日祝・冬休み毎日'};
function ruleIndex(e, s=DATE){
  const md = s.slice(5), t = (s===DATE && KUBUN) || dayType(s);
  const off = t==='土' || t==='日' || t==='祝日';
  return e.sched.findIndex(r => inMD(md, r.from, r.to) &&
    (r.days==='all' || (r.days==='土日祝' && off) || (r.days==='平日' && !off) ||(r.days==='休日' && (off || inMD(md, ...WINTER)))));
}
const ruleLabel = r => { const f=x=>x.split('-').map(Number).join('/'); return `${f(r.from)}〜${f(r.to)} ${DAYS_LABEL[r.days]}` };
// [{e, times}]：その日に実施するイベントだけ（times は CFG 内の配列そのもの）
let _evCache = null;
function todayEvents(){
  const key = DATE+'|'+KUBUN;
  if(_evCache && _evCache.key===key && _evCache.src===CFG.events) return _evCache.list;
  const list = [];
  for(const e of CFG.events){ const i=ruleIndex(e); if(i>=0 && e.sched[i].times.length) list.push({e, times:e.sched[i].times}) }
  _evCache = {key, src:CFG.events, list};
  return list;
}

/* ---------- 推定モデル ---------- */
// 館内にいる人数：各時台の入館者がその時間内に均等に入り、平均滞在時間だけ館内にいると仮定
function occ(t){
  if(t<OPEN || t>=CLOSE) return 0;
  const g = getDay(), E = g.E, D = CFG.dwell;
  let s = 0;
  (g.H || VISITOR_HOURS).forEach((h,i)=>{
    const a = Math.max(h*60, OPEN), b = (h+1)*60;
    const lo = Math.max(a, t-D), hi = Math.min(b, t);
    if(hi>lo) s += E[i]*(hi-lo)/(b-a);
  });
  return s;
}
// イベントの影響（開始20分前から高まり、終了15分後に戻る）0〜1
function evFactor(t, st, dur){
  const end = st+dur;
  if(t>=st-20 && t<st) return (t-(st-20))/20;
  if(t>=st && t<=end) return 1;
  if(t>end && t<=end+15) return 1-(t-end)/15;
  return 0;
}
function shares(t){
  const w = {}; ORDER.forEach(a=>w[a]=AREAS[a].w);
  for(const {e,times} of todayEvents()) for(const st of times) w[e.area] += e.boost*evFactor(t,st,e.dur);
  const sum = ORDER.reduce((s,a)=>s+w[a],0);
  ORDER.forEach(a=>w[a]/=sum);
  return w;
}
function areaPeople(a,t=T){ return occ(t)*shares(t)[a] }
const areaRatio = (a,t=T) => areaPeople(a,t)/AREAS[a].cap;
const levelOf = r => r<.6 ? 1 : r<.9 ? 2 : 3;
const areaLevel = (a,t=T) => levelOf(areaRatio(a,t));
// 予測日は「多めの側」の人数（getDay().scale 倍）で必要人数を計算する
// エリアごとに切り上げて足すと、境目（100人→101人など）でエリアの数だけ一度に増え、
// 入館が1%変わっただけで合計が±2人以上ぶれる。そこで小数のまま合計してから1回だけ切り上げ、
// エリアへは「最大剰余法」で整数に配る（エリアの推奨人数の合計＝必要人数）
function areaNeedRaw(a,t){
  let n = Math.max(1, areaPeople(a,t)*getDay().scale/CFG.perStaff);
  for(const {e,times} of todayEvents()) if(e.area===a) for(const st of times) if(evFactor(t,st,e.dur)>=.5) n = Math.max(n, e.minStaff);
  return n;
}
function needAlloc(t){
  const raw = ORDER.map(a=>areaNeedRaw(a,t));
  const total = Math.ceil(raw.reduce((s,v)=>s+v,0) - 1e-9);
  const by = raw.map(Math.floor);
  let rest = total - by.reduce((s,v)=>s+v,0);
  raw.map((v,i)=>[v-by[i],i]).sort((x,y)=>y[0]-x[0]).forEach(([,i])=>{ if(rest>0){ by[i]++; rest-- } });
  return {total, by:Object.fromEntries(ORDER.map((a,i)=>[a,by[i]]))};
}
const areaNeed  = (a,t=T) => needAlloc(t).by[a];
const totalNeed = (t=T) => needAlloc(t).total;
const slotOf = t => Math.max(SLOT_HOURS[0], Math.min(SLOT_HOURS.at(-1), Math.floor(t/60)));
const slotRange = h => [Math.max(h*60,OPEN), Math.min((h+1)*60,CLOSE)];
function slotStats(h){
  const [a,b] = slotRange(h); let need=0, occMax=0, needAt=a;
  for(let t=a;t<b;t+=10){ const n=totalNeed(t); if(n>need){need=n;needAt=t} occMax=Math.max(occMax,occ(t)) }
  const g = getDay(), i = (g.H || VISITOR_HOURS).indexOf(h);
  return {entries: i>=0 ? g.E[i] : null, occMax, need, needAt, placed: placed(h)};
}
// 配置人数は 9時台を先頭に時刻で引く。保存済みの古い設定（17時台まで）にない時台は最後の値を使う
const placed = h => { const a = CFG.staffing[getDay().kubun]; return a[h-9] ?? a[a.length-1] };
function addPlaced(h, d){
  const a = CFG.staffing[getDay().kubun];
  while(a.length <= h-9) a.push(a[a.length-1]);
  a[h-9] = Math.max(0, a[h-9] + d);
}
let _peakCache=null;
function peak(){
  if(_peakCache) return _peakCache;
  let best={t:OPEN,v:0}; for(let t=OPEN;t<CLOSE;t+=10){ const v=occ(t); if(v>best.v) best={t,v} }
  return _peakCache=best;
}

/* ---------- 表示ヘルパー ---------- */
const $ = s => document.querySelector(s);
const fmt = m => `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`;
const hhmm = m => `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
const num = v => Math.round(v).toLocaleString('ja-JP');
const ab = (a,cls='ab') => `<span class="${cls}" style="background:${AREAS[a].c}">${AREAS[a].n}</span>`;
function nextEvents(t=T, n=3){
  const list=[]; for(const {e,times} of todayEvents()) for(const st of times) if(st+e.dur>=t) list.push({st,e});
  return list.sort((x,y)=>x.st-y.st).slice(0,n);
}

/* ---------- 共通ヘッダー ---------- */
function headerHTML(page){
  return `
  <div class="hd-row">
    <div class="date-nav">
      <button class="btn sq" id="prevDay" aria-label="前日">‹</button>
      <label class="date-pick"><span id="dateLabel" class="num"></span><input type="date" id="dateIn" aria-label="日付"></label>
      <button class="btn sq" id="nextDay" aria-label="翌日">›</button>
      <button class="btn" id="todayBtn">今日</button>
    </div>
    <div class="kind" id="kind"></div>
    <nav class="tabs">
      <a href="index.html" class="${page==='map'?'on':''}">混雑マップ</a>
      <a href="staff.html" class="${page==='staff'?'on':''}">人員配置</a>
    </nav>
  </div>
  <div class="hd-row time-row">
    <div class="clock"><span class="t num" id="clk"></span><button class="btn" id="nowBtn">現在時刻</button></div>
    <div class="scrub">
      <svg class="spark" id="spark" preserveAspectRatio="none" aria-hidden="true"></svg>
      <input type="range" id="time" step="10" aria-label="時刻">
      <div class="hours num" id="hourTicks"></div>
    </div>
  </div>`;
}
function renderHeader(){
  const d = getDay();
  $('#dateLabel').textContent = `${DATE.slice(0,4)}年 ${dateLabel(DATE)}`;
  $('#dateIn').value = DATE;
  $('#kind').innerHTML = `
    <span class="tag ${d.kind==='実績'?'tag-real':'tag-fc'}">${d.kind}</span>
    ${d.kind==='予測'
      ? `<select id="dtype" class="dtype" aria-label="日の種類">${DAY_TYPES.map(t=>`<option value="${t}" ${t===d.type?'selected':''}>${DAY_TYPE_LABEL[t]}${t===dayType(DATE)?'':'（手動）'}</option>`).join('')}</select>`
      : `<span class="tag">${DAY_TYPE_LABEL[d.type]}</span>`}
    <span class="tot num">入館 ${num(d.total)}人${d.kind==='予測'?`<small>（${num(d.lo)}〜${num(d.hi)}人）</small>`:''}</span>
    <span class="tag">営業 ${fmt(OPEN)}〜${fmt(CLOSE)}</span>
    <span class="muted">${d.basis}</span>`;
  $('#clk').textContent = fmt(T);
  const tm = $('#time'); tm.min = OPEN; tm.max = CLOSE-10; tm.value = T;
  const ticks = []; for(let x=Math.ceil(OPEN/60); x*60<=CLOSE-10; x++) ticks.push(x);
  $('#hourTicks').innerHTML = ticks.map(x=>`<span style="left:${(x*60-OPEN)/(CLOSE-10-OPEN)*100}%">${x}時</span>`).join('');
  // スライダーの背景に館内推定人数の推移を描く
  const W=1000,H=40, xs=t=>(t-OPEN)/(CLOSE-10-OPEN)*W, pk=Math.max(peak().v,1);
  let p=`M0,${H}`; for(let t=OPEN;t<CLOSE;t+=10) p+=` L${xs(t).toFixed(1)},${(H-occ(t)/pk*(H-4)).toFixed(1)}`; p+=` L${W},${H} Z`;
  let ev=''; for(const {e,times} of todayEvents()) for(const st of times) ev+=`<rect x="${xs(st)}" y="0" width="${Math.max(2,e.dur/(CLOSE-10-OPEN)*W)}" height="${H}" class="sp-ev"/>`;
  $('#spark').setAttribute('viewBox',`0 0 ${W} ${H}`);
  $('#spark').innerHTML = `${ev}<path d="${p}" class="sp-area"/><line x1="${xs(T)}" x2="${xs(T)}" y1="0" y2="${H}" class="sp-now"/>`;
}
let _render = ()=>{};
function setT(t){ T=Math.max(OPEN,Math.min(CLOSE-10,t)); save(); _render() }
function setDate(s){ if(!s) return; DATE=s; KUBUN=null; applyHours(); invalidate(); save(); _render() }
function nowMin(){ const d=new Date(); return d.getHours()*60+Math.floor(d.getMinutes()/10)*10 }
function initHeader(page, render){
  _render = render;
  const bar = $('#bar');
  bar.innerHTML = headerHTML(page);
  bar.addEventListener('input', e=>{ if(e.target.id==='time') setT(+e.target.value) });
  bar.addEventListener('change', e=>{ if(e.target.id==='dateIn') setDate(e.target.value);
    if(e.target.id==='dtype'){ KUBUN = e.target.value===dayType(DATE) ? null : e.target.value; invalidate(); save(); _render() } });
  bar.addEventListener('click', e=>{
    const b = e.target.closest('button'); if(!b) return;
    if(b.id==='prevDay') setDate(addDays(DATE,-1));
    if(b.id==='nextDay') setDate(addDays(DATE,1));
    if(b.id==='todayBtn') setDate(todayStr());
    if(b.id==='nowBtn'){ setDate(todayStr()); const n=nowMin(); setT(n>=OPEN&&n<CLOSE ? n : 720) }   // setDate で今日の営業時間に切り替わってから判定
  });
  // 最初に開いたときだけ今日・現在時刻に合わせる
  let first=true; try{ first=!sessionStorage.getItem('mb3'); sessionStorage.setItem('mb3','1') }catch(e){}
  if(first){ DATE=todayStr(); KUBUN=null; applyHours(); invalidate(); const n=nowMin(); if(n>=OPEN&&n<CLOSE) T=n; save() }
  document.addEventListener('keydown', e=>{
    if(e.target.tagName==='INPUT') return;
    if(e.key==='ArrowRight') setT(T+10);
    if(e.key==='ArrowLeft')  setT(T-10);
  });
}
