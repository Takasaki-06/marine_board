/* =========================================================
   入館者数の予測
   ・日の種類（平日／土／日／祝日／お盆・年末年始）を暦から判定
   ・予測 ＝ その月の平日平均 × 日の種類ごとの係数（1年分から計算）
   ・時間帯 ＝ 予測合計 × 時間帯の配分（平日／休日別）
   ・予測の幅 ＝ 過去データで予測を試したときの「実績÷予測」の分布
   data-visitors.js の後、common.js の前に読み込む
   ========================================================= */

/* ---------- 日付の文字列 ---------- */
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parseYmd = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d) };

/* ---------- 日本の祝日（2020年以降の祝日法。1980〜2099年で有効） ---------- */
const _holCache = {};
function jpHolidays(y){
  if(_holCache[y]) return _holCache[y];
  const H = new Set(), add = (m,d)=>H.add(ymd(new Date(y,m-1,d)));
  const nthMon = (m,n)=>{ const first=new Date(y,m-1,1).getDay(); return 1+((8-first)%7)+(n-1)*7 };
  const k = Math.floor((y-1980)/4);
  add(1,1); add(1,nthMon(1,2)); add(2,11); add(2,23);
  add(3,Math.floor(20.8431+0.242194*(y-1980)-k));           // 春分の日
  add(4,29); add(5,3); add(5,4); add(5,5);
  add(7,nthMon(7,3)); add(8,11); add(9,nthMon(9,3));
  add(9,Math.floor(23.2488+0.242194*(y-1980)-k));           // 秋分の日
  add(10,nthMon(10,2)); add(11,3); add(11,23);
  // 国民の休日：祝日に挟まれた平日
  for(const s of [...H]){ const d=parseYmd(s); d.setDate(d.getDate()+2);
    const mid=new Date(d); mid.setDate(mid.getDate()-1);
    if(H.has(ymd(d)) && !H.has(ymd(mid)) && mid.getDay()!==0) H.add(ymd(mid)) }
  // 振替休日：日曜の祝日の次の平日
  for(const s of [...H].sort()){ const d=parseYmd(s); if(d.getDay()!==0) continue;
    do{ d.setDate(d.getDate()+1) }while(H.has(ymd(d))); H.add(ymd(d)) }
  return _holCache[y]=H;
}
const isHoliday = s => jpHolidays(+s.slice(0,4)).has(s);
const isSpecial = s => { const md=s.slice(5); return (md>='12-29'||md<='01-03') || (md>='08-13'&&md<='08-16') };
// 冬休み（12/24〜1/6）。体験イベントが毎日ある期間
const isWinter  = s => { const md=s.slice(5); return md>='12-24' || md<='01-06' };

const DAY_TYPES = ['平日','冬休み','土','日','祝日','特別'];
const DAY_TYPE_LABEL = {平日:'平日', 冬休み:'冬休み平日', 土:'土曜', 日:'日曜', 祝日:'祝日', 特別:'お盆・年末年始'};
// 土日はそのまま、平日の祝日は「祝日」、平日のお盆・年末年始は「特別」、それ以外の冬休みの平日は「冬休み」
function dayType(s){
  const w = parseYmd(s).getDay();
  if(w===6) return '土';
  if(w===0) return '日';
  if(isHoliday(s)) return '祝日';
  if(isSpecial(s)) return '特別';
  if(isWinter(s)) return '冬休み';
  return '平日';
}
// 配置人数・時間帯の配分のパターン用。冬休み平日は過去の入館が平日並みなので「平日」
const kubunOf = t => (t==='平日' || t==='冬休み') ? '平日' : '休日';

/* ---------- 学習データ ---------- */
const weekKey = s => { const d=parseYmd(s); const th=new Date(d); th.setDate(d.getDate()+3-((d.getDay()+6)%7));
  const y=th.getFullYear(), w=1+Math.round(((th-new Date(y,0,4))/864e5-3+((new Date(y,0,4).getDay()+6)%7))/7); return `${y}-${w}` };
const TRAIN = VISITORS.map(([s,,E])=>({s, m:+s.slice(5,7), t:dayType(s), wk:weekKey(s), E, y:E.reduce((a,b)=>a+b,0)}));

/* ---------- モデル：月の平日平均 × 日の種類の係数 ---------- */
function fitModel(excludeWeek=null){
  const rows = excludeWeek ? TRAIN.filter(r=>r.wk!==excludeWeek) : TRAIN;
  const mean = a => a.reduce((x,y)=>x+y,0)/a.length;
  const base = {};
  for(let m=1;m<=12;m++){ const g=rows.filter(r=>r.m===m&&r.t==='平日').map(r=>r.y); if(g.length) base[m]=mean(g) }
  const factor = {};
  for(const t of DAY_TYPES){ const g=rows.filter(r=>r.t===t && base[r.m]).map(r=>r.y/base[r.m]); factor[t] = g.length ? mean(g) : (kubunOf(t)==='平日'?1:factor['日']||1.7) }
  const profile = {};
  for(const k of ['平日','休日']){ const sum=Array(VISITOR_HOURS.length).fill(0);
    rows.filter(r=>kubunOf(r.t)===k).forEach(r=>r.E.forEach((e,i)=>sum[i]+=e));
    const tot=sum.reduce((a,b)=>a+b,0); profile[k]=sum.map(v=>v/tot) }
  return {base, factor, profile, n:rows.length};
}
function predictTotal(model, m, t){ return model.base[m]*model.factor[t] }
function predictHours(model, m, t){ const tot=predictTotal(model,m,t); return model.profile[kubunOf(t)].map(p=>p*tot) }

const MODEL = fitModel();

/* ---------- 予測の幅：同じ週を除いて予測 → 実績÷予測 の分布 ---------- */
let _calib = null;
function calibration(){
  if(_calib) return _calib;
  const cache = {}, ratios = [];
  for(const r of TRAIN){ const md = cache[r.wk] || (cache[r.wk]=fitModel(r.wk)); ratios.push(r.y/predictTotal(md,r.m,r.t)) }
  ratios.sort((a,b)=>a-b);
  const q = p => ratios[Math.round(p*(ratios.length-1))];
  return _calib = {p10:q(.1), p50:q(.5), p80:q(.8), p90:q(.9), n:ratios.length};
}
