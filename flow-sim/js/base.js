/* =========================================================
   基本データ：営業時間・エリア・フロアマップ・イベント時刻・その日の入館者数
   （スタッフボードから必要な部分だけ写したもの。このアプリ単独で動く）
   data-visitors.js・forecast.js の後に読み込む
   ========================================================= */

/* ---------- 表示ヘルパー ---------- */
const $ = s => document.querySelector(s);
const fmt = m => `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`;
const num = v => Math.round(v).toLocaleString('ja-JP');
const WD = ['日','月','火','水','木','金','土'];
function todayStr(){ return ymd(new Date()) }
function addDays(s,n){ const d=parseYmd(s); d.setDate(d.getDate()+n); return ymd(d) }
const dateLabel = s => { const d=parseYmd(s); return `${d.getMonth()+1}/${d.getDate()}(${WD[d.getDay()]})` };

/* ---------- 営業時間（分） ---------- */
// 上から順に、最初に当てはまった期間を使う（出典：公式の日程ページ 2026-12-02 時点）
const HOURS = [
  {from:'2026-12-24', to:'2026-12-25', open:600, close:1260},   // クリスマスナイト 10:00〜21:00
  {from:'2026-12-01', to:'2027-01-11', open:600, close:1020},   // 冬 10:00〜17:00
  {from:'2026-10-01', to:'2026-11-30', open:570, close:1050},   // 秋 9:30〜17:30
];
const HOURS_DEFAULT = {open:570, close:1050};                   // 上以外 9:30〜17:30
const hoursOf = s => HOURS.find(h=>s>=h.from && s<=h.to) || HOURS_DEFAULT;
let DATE = todayStr(), KUBUN = null, OPEN = 570, CLOSE = 1050;
function applyHours(){ ({open:OPEN, close:CLOSE} = hoursOf(DATE)) }

/* ---------- エリア（混雑を見る単位。cap＝快適に過ごせる目安人数：仮定） ---------- */
// 水族館の回答（2026-12-10）：大水槽と深海、スナメリとクラゲはまとめる。近海と奄美は分ける。
// レストラン・ロビー（ショップまわり）も混雑を見たい。focus＝特に気をつけたい所として聞いたこと
const AREAS = {
  S:  {n:'S', name:'ショープール',             short:'ショー',       c:'#c8553d', cap:600, focus:'ショーの始まりから終わりまで（前後の移動で混む）'},
  A1a:{n:'1', name:'九州の近海（入口側）',      short:'近海・入口',   c:'#1478b4', cap:120, focus:'入口から開けた所までが狭い。ショー終わりに人が多い'},
  A1b:{n:'1', name:'九州の近海（奥）',          short:'近海・奥',     c:'#3d93c6', cap:200},
  A2: {n:'2', name:'九州水の森',               short:'水の森',       c:'#2a6b5a', cap:150},
  A3: {n:'3', name:'外洋大水槽・九州の深海',     short:'大水槽・深海', c:'#b07810', cap:450, focus:'大水槽イベントの前後。大水槽前のスロープが狭い'},
  A4: {n:'4', name:'かいじゅうアイランド',       short:'アイランド',   c:'#a34a78', cap:350, focus:'囲われていないのでトラブルが起きやすい。雨の日は屋根の下に固まる'},
  A6: {n:'6', name:'スナメリ・九州のクラゲ',     short:'スナメリ・クラゲ', c:'#1a8a96', cap:300, focus:'クラゲエリアが狭い'},
  A8a:{n:'8', name:'奄美の海と森（海）',        short:'奄美・海',     c:'#b4501c', cap:100},
  A8b:{n:'8', name:'奄美の海と森（森）',        short:'奄美・森',     c:'#c9743f', cap:90},
  A9: {n:'9', name:'うみのたね',               short:'うみのたね',   c:'#2a7fb0', cap:150, focus:'子ども向けの展示'},
  A10:{n:'10',name:'九州の水鳥',               short:'水鳥',         c:'#4f7f4a', cap:80},
  R:  {n:'R', name:'レストラン',               short:'レストラン',   c:'#8a6d3b', cap:160, focus:'混雑時のレストラン'},
  L:  {n:'L', name:'ロビー・ショップ',          short:'ショップ',     c:'#6b7a8f', cap:200, focus:'お土産のところが混むと面倒'},
};
const ZONES = ['S','A1a','A1b','A2','A3','A4','A6','A8a','A8b','A9','A10','R','L'];
let ORDER = ZONES.slice();       // 混雑を見る場所（エリア＋通路。通路は sim.js で足す）
const levelOf = r => r<.6 ? 1 : r<.9 ? 2 : 3;
const LV = ['通常','やや混雑','混雑'];
// 前の版のメモのエリア名を今の名前に
const OLD_AREA = {A1:'A1a', A5:'A3', A7:'A6', A8:'A8a'};

/* ---------- フロアマップ（座標は画像のピクセル位置。x,y,r＝エリアの範囲：タップ・混雑の色） ---------- */
const MAPS = {
  '3F':{img:'maps/3F.png', w:668, h:348, spots:[
    {a:'S',  x:205, y:250, r:65},
    {a:'A1a',x:300, y:100, r:55},
    {a:'A1b',x:460, y:125, r:65},
    {a:'A2', x:560, y:210, r:50},
  ]},
  '2F':{img:'maps/2F.png', w:668, h:430, spots:[
    {a:'S',  x:105, y:255, r:45},
    {a:'A8a',x:350, y:135, r:38},
    {a:'A8b',x:268, y:140, r:38},
    {a:'A6', x:445, y:150, r:45},
    {a:'A3', x:465, y:305, r:60},
    {a:'A10',x:185, y:295, r:35},
    {a:'L',  x:345, y:335, r:45},
  ]},
  '1F':{img:'maps/1F.png', w:668, h:448, spots:[
    {a:'A9', x:150, y:100, r:45},
    {a:'A6', x:350, y:72,  r:45},
    {a:'A3', x:320, y:190, r:42},
    {a:'A4', x:565, y:330, r:125},
    {a:'R',  x:105, y:215, r:40},
  ]},
};
const FLOORS = ['3F','2F','1F'];
const floorsOf = a => a && a[0]==='C' ? [CORR[a].f] : FLOORS.filter(f=>MAPS[f].spots.some(s=>s.a===a));

/* ---------- イベント時刻 ---------- */
// sched の上から順に、最初に当てはまった期間の times を使う
//   from/to … 'MM-DD'（from>to なら年をまたぐ）
//   days … 'all'=毎日 / '土日祝' / '平日'=土日祝以外 / '休日'=土日祝＋冬休み(12/24〜1/6)は毎日
//   times が空の期間は「その日はなし」
// few … 定員のある体験など、館内の1割は集まらないもの（参加率を boost から決める。sim.js の evDefault）
// 出典：公式のショースケジュール・体験ページ（2026-12-02 時点。10/1〜1/11 分のみ掲載。それ以外は仮）
const EVENTS = [
  {name:'イルカ・アシカショー', area:'S', dur:30, boost:.35,
    sched:[{from:'12-01', to:'01-11', days:'all',  times:[690,810,900]},
           {from:'10-01', to:'11-30', days:'平日', times:[660,810,930]},
           {from:'10-01', to:'11-30', days:'土日祝', times:[660,750,840,930]},
           {from:'01-01', to:'12-31', days:'all',  times:[630,720,840,960]}]},
  {name:'イルカショー（クリスマスナイト）', area:'S', dur:20, boost:.35,
    sched:[{from:'12-24', to:'12-25', days:'all', times:[1020,1140]}]},
  {name:'音と光のイワシショー', area:'A3', dur:10, boost:.05,
    sched:[{from:'12-24', to:'12-25', days:'all', times:[1080,1185]}]},
  {name:'外洋大水槽ショー', area:'A3', dur:10, boost:.05,
    sched:[{from:'12-01', to:'01-11', days:'all',  times:[675,780,870]},
           {from:'10-01', to:'11-30', days:'平日', times:[705,780,900]},
           {from:'10-01', to:'11-30', days:'土日祝', times:[675,765,855]}]},
  {name:'GOGOアザラシ', area:'A4', dur:10, boost:.04,
    sched:[{from:'12-01', to:'01-11', days:'all', times:[650]},
           {from:'10-01', to:'11-30', days:'all', times:[640]}]},
  {name:'ペンギンパレード', area:'A4', dur:10, boost:.06,
    sched:[{from:'12-01', to:'01-11', days:'all',  times:[765]},
           {from:'10-01', to:'11-30', days:'平日', times:[740]},
           {from:'10-01', to:'11-30', days:'土日祝', times:[710]}]},
  {name:'アイランドトーク', area:'A4', dur:10, boost:.03,
    sched:[{from:'12-24', to:'01-04', days:'all',  times:[885]},
           {from:'12-01', to:'01-11', days:'平日', times:[750]},
           {from:'12-01', to:'01-11', days:'土日祝', times:[885]},
           {from:'10-01', to:'11-30', days:'平日', times:[760]},
           {from:'10-01', to:'11-30', days:'土日祝', times:[900]}]},
  {name:'スナメリトーク', area:'A6', dur:10, boost:.03,
    sched:[{from:'12-24', to:'01-04', days:'all',  times:[]},
           {from:'12-01', to:'01-11', days:'平日', times:[850]},
           {from:'10-01', to:'11-30', days:'平日', times:[870]}]},
  {name:'おやすみペンギン', area:'A4', dur:5, boost:.02,
    sched:[{from:'12-01', to:'01-11', days:'all', times:[940]},
           {from:'10-01', to:'11-30', days:'all', times:[970]}]},
  {name:'エサやり体験「パクパクイルカ」', area:'A4', dur:15, boost:.04, few:true,
    sched:[{from:'10-01', to:'11-30', days:'休日', times:[750]},
           {from:'12-01', to:'01-11', days:'休日', times:[800]}]},
  {name:'ドキドキサメタッチ', area:'A3', dur:30, boost:.02, few:true,
    sched:[{from:'11-01', to:'02-29', days:'休日', times:[630,810]}]},
  {name:'貸切バックヤードツアー', area:'A3', dur:30, boost:.01, few:true,
    sched:[{from:'11-01', to:'02-29', days:'休日', times:[690,930]}]},
  {name:'アザラシと記念写真', area:'A4', dur:15, boost:.03, few:true,
    sched:[{from:'12-24', to:'12-25', days:'all',   times:[910]},
           {from:'11-01', to:'01-11', days:'土日祝', times:[840]}]},
];
const WINTER = ['12-24','01-06'];
const inMD = (md,from,to) => from<=to ? (md>=from && md<=to) : (md>=from || md<=to);
function todayEvents(){
  const md = DATE.slice(5), t = KUBUN || dayType(DATE), off = t==='土' || t==='日' || t==='祝日', list = [];
  for(const e of EVENTS){
    const r = e.sched.find(r => inMD(md, r.from, r.to) &&
      (r.days==='all' || (r.days==='土日祝' && off) || (r.days==='平日' && !off) || (r.days==='休日' && (off || inMD(md, ...WINTER)))));
    if(r && r.times.length) list.push({e, times:r.times});
  }
  return list;
}

/* ---------- その日の時台別入館者数（実績 or 予測） ---------- */
const NIGHT_RATE = .3;   // 夜間営業の夜の来館：日中の予測合計に対する割合（過去データがないための仮定）
// 予測の入館者を、その日の入館できる時間（開館〜閉館1時間前）に寄せる（合計は変えない）
function fitToHours(E){
  const lastEntry = CLOSE-60, out = E.slice();
  const ok = VISITOR_HOURS.map(h => (h+1)*60>OPEN && h*60<lastEntry);
  const first = ok.indexOf(true), last = ok.lastIndexOf(true);
  if(first<0) return out;
  VISITOR_HOURS.forEach((h,i)=>{ if(ok[i]) return; const j = i<first ? first : last; out[j]+=out[i]; out[i]=0 });
  return out;
}
function nightEntries(dayTotal){
  const hs = []; for(let h=17; h*60<CLOSE-60; h++) if(!VISITOR_HOURS.includes(h)) hs.push(h);
  if(!hs.length) return {H:[], E:[]};
  const w = hs.map((_,i)=>hs.length-i), ws = w.reduce((a,b)=>a+b,0);
  return {H:hs, E:w.map(x=>Math.round(dayTotal*NIGHT_RATE*x/ws))};
}
// 10分ごとの入館者数（水族館から 2026-12-23 受領。team-u-10min-entry-data.xlsx）
// 休日・平日それぞれ中位の日の 10時台・11時台。0分〜50分の6つ。合計は VISITORS の時台の人数と同じ
// この2日はそのままの人数になり、ほかの日は 10時台・11時台の中の割合として使う（sim.js の tenMin）
const TEN_MIN_SAMPLE = {
  休日:{date:'2025-09-06', 10:[164,150,135,112,97,90], 11:[164,155,147,131,115,106]},
  平日:{date:'2025-10-28', 10:[84,76,68,57,49,46],     11:[88,84,80,71,62,57]},
};
const BY_DATE = Object.fromEntries(VISITORS.map(r=>[r[0], r]));
let _day = null;
function getDay(){
  const key = DATE+'|'+KUBUN;
  if(_day && _day.key===key) return _day;
  const rec = BY_DATE[DATE], m = +DATE.slice(5,7);
  let res;
  if(rec){
    res = {kind:'実績', type:dayType(DATE), H:VISITOR_HOURS, E:rec[2]};
  } else {
    const t = KUBUN || dayType(DATE), c = calibration();
    const Ed = fitToHours(predictHours(MODEL, m, t)).map(Math.round);
    const nt = nightEntries(Ed.reduce((a,b)=>a+b,0));
    const E = [...Ed, ...nt.E], tot = E.reduce((a,b)=>a+b,0);
    res = {kind:'予測', type:t, H:[...VISITOR_HOURS, ...nt.H], E, lo:tot*c.p10, hi:tot*c.p90};
  }
  res.key = key; res.total = res.E.reduce((a,b)=>a+b,0);
  return _day = res;
}
function setDay(s, kubun=null){ DATE = s; KUBUN = kubun; applyHours(); _day = null }
