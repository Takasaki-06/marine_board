/* =========================================================
   設定項目の一覧と、設定値の当てはめ
   ・優先順：管理者が画面で保存した値（SHARED）→ js/settings.js → 初期値（SIM_DEFAULTS）
   ・SETTINGS は設定項目の一覧（棚卸し用。tools/settings_inventory.js が CSV にする）
     キーは設定（SIMC）の中の場所。'*' は「立ち寄り先ごと」「イベントごと」などの繰り返し
   ・min・max は設定画面で入れられる範囲（% の項目は 0〜1）。範囲外の値は使わない
   ・SIM_DEFAULTS に項目を足したら、ここにも1行足す
   ・settings.js の後、sim.js の前に読み込む
   ========================================================= */
const SETTINGS = [
  {key:'mult',           card:'基本',                 label:'入館者数の倍率（すべての日）', unit:'倍', min:.1, max:3, step:.1},
  {key:'seed',           card:'基本',                 label:'乱数の種（変えると別の1日になる）', min:1, max:999999, step:1},
  {key:'dayMult',        card:'来館が増える・減る日', label:'日付ごとの入館の倍率と理由'},
  {key:'walk.speed',     card:'通路を歩く',           label:'空いているときの歩く速さ', unit:'m/分', min:10, max:90, step:5},
  {key:'walk.jam',       card:'通路を歩く',           label:'通路に入れる上限の密度', unit:'人/㎡', min:1, max:5, step:.5},
  {key:'rain.area',      card:'雨の日',               label:'外のエリア'},
  {key:'rain.visit',     card:'雨の日',               label:'そのエリアに立ち寄る人', unit:'%', pct:1, min:0, max:1},
  {key:'rain.cap',       card:'雨の日',               label:'目安人数（屋根の下に固まる）', unit:'%', pct:1, min:.01, max:1},
  {key:'rain.width',     card:'雨の日',               label:'アイランドの通路の幅', unit:'%', pct:1, min:.05, max:1},
  {key:'rain.dwell',     card:'雨の日',               label:'室内の展示の滞在', unit:'倍', min:1, max:2, step:.05},
  {key:'pool.seats',     card:'ショープール',         label:'席数', unit:'人', min:1, max:5000, step:50},
  {key:'pool.open',      card:'ショープール',         label:'開場（開始の何分前）', unit:'分', min:0, max:60, step:1},
  {key:'pool.admit',     card:'ショープール',         label:'1分に入場できる人数', unit:'人', min:1, max:1000, step:1},
  {key:'pool.front',     card:'ショープール',         label:'入口前に並べる人数', unit:'人', min:0, max:2000, step:10},
  {key:'pool.spill',     card:'ショープール',         label:'並びきれない列のはみ出し先'},
  {key:'pool.release',   card:'ショープール',         label:'終了後の退場にかかる時間', unit:'分', min:1, max:60, step:1},
  {key:'ev.*.rate',      card:'ショー・イベント',     label:'参加率', unit:'%', pct:1, min:0, max:1},
  {key:'ev.*.lead',      card:'ショー・イベント',     label:'向かい始め（開始の何分前）', unit:'分', min:1, max:90, step:1},
  {key:'meal.share',     card:'昼食（レストラン）',   label:'レストランに寄る人', unit:'%', pct:1, min:0, max:1},
  {key:'meal.at',        card:'昼食（レストラン）',   label:'いちばん多い時刻', unit:'時刻', time:1, min:540, max:1200},
  {key:'meal.spread',    card:'昼食（レストラン）',   label:'時刻のばらつき', unit:'分', min:5, max:120, step:5},
  {key:'route',          card:'順路と立ち寄り先',     label:'順路（回る順番・入れる立ち寄り先）'},
  {key:'stops.*.dwell',  card:'順路と立ち寄り先',     label:'平均滞在', unit:'分', min:1, max:240, step:1},
  {key:'stops.*.visit',  card:'順路と立ち寄り先',     label:'立ち寄る', unit:'%', pct:1, min:0, max:1},
  {key:'stops.*.flow',   card:'順路と立ち寄り先',     label:'1分に入れる', unit:'人', min:1, max:500, step:1},
  {key:'cap.*',          card:'エリアの目安人数',     label:'目安人数', unit:'人', min:1, max:5000, step:10},
  {key:'over',           card:'10分毎の入館者',       label:'10分毎の入館者の書き換え（日付ごと）'},
  {key:'meal.shareWd',   card:'昼食（レストラン）',   label:'レストランに寄る人（平日。meal.share は休日）', unit:'%', pct:1, min:0, max:1},
];

/* ---------- 設定値の当てはめ ---------- */
const _segs = k => String(k).split('.');
// 指定（'*' 可）がキーそのもの、またはキーの上の階層に当たるか（'pool' は 'pool.seats' に当たる）
const _hit = (pat, key) => { const p = _segs(pat), k = _segs(key); return p.length<=k.length && p.every((s,i)=>s==='*' || s===k[i]) };
// 細かい指定ほど強い（'*' より名前、上の階層より下の階層）
const _spec = pat => _segs(pat).reduce((s,x)=>s+(x==='*'?1:2), 0);
const _get = (o, k) => _segs(k).reduce((x,p)=>x?.[p], o);
function _set(o, k, v){ const ps = _segs(k), last = ps.pop(); ps.reduce((x,p)=>x[p] ??= {}, o)[last] = v }

// 初期値の上にかぶせる値。settings.js は、いちばん細かく当たる指定（pool: {seats:…} のような入れ子はその中を見る）。無ければ undefined
function setValue(key){ return Object.hasOwn(SHARED, key) ? structuredClone(SHARED[key]) : codeValue(key) }
// 管理者が画面で保存した値（js/cloud.js が Firestore から読む）：キー（'*' なし）→ 値
let SHARED = {};
function setShared(values){ SHARED = Object.fromEntries(Object.entries(values || {}).filter(([k,v])=>settingOk(k, v))) }

const defOf = key => SETTINGS.find(s=>_segs(s.key).length===_segs(key).length && _hit(s.key, key));
// 使ってよい値か（壊れた値が入っても、全員の画面が止まらないように）
function settingOk(key, v){
  const s = defOf(key); if(!s) return false;
  const obj = x => !!x && typeof x==='object' && !Array.isArray(x);
  const between = (x, lo, hi) => typeof x==='number' && isFinite(x) && x>=lo && x<=hi;
  const days = f => obj(v) && Object.entries(v).every(([d,x])=>/^\d{4}-\d{2}-\d{2}$/.test(d) && obj(x) && f(x));
  const id = _segs(key)[1];
  if(key==='route') return Array.isArray(v) && v.length>0 && new Set(v).size===v.length && v.every(a=>a!=='R' && Object.hasOwn(STOPS, a));
  if(key==='dayMult') return days(x=>between(x.mult, .1, 3) && (x.note==null || typeof x.note==='string'));
  if(key==='over') return days(x=>Object.entries(x).every(([t,n])=>/^\d+$/.test(t) && Number.isInteger(n) && between(n, 0, 5000)));
  if(key==='rain.area' || key==='pool.spill') return v!=='S' && ZONES.includes(v);
  if(s.key.startsWith('stops.') && !Object.hasOwn(STOPS, id)) return false;
  if(s.key.startsWith('cap.') && (id==='S' || !ZONES.includes(id))) return false;
  if(s.key.startsWith('ev.') && !EVENTS.some(e=>e.name===id)) return false;
  return between(v, s.min, s.max) && (key!=='seed' || Number.isInteger(v));
}

// settings.js に書いた値
function codeValue(key){
  const V = SETTINGS_VALUES; let best, bs = -1;
  for(const p in V){
    if(!_hit(p, key) || _spec(p)<=bs) continue;
    const rest = _segs(key).slice(_segs(p).length).join('.'), v = rest ? _get(V[p], rest) : V[p];
    if(v!==undefined){ bs = _spec(p); best = v }
  }
  return best===undefined ? undefined : structuredClone(best);
}

// 初期値（SIM_DEFAULTS）にある設定のキー。順路・日ごとの倍率は丸ごと1つ。イベント（ev）は名前ごとなので別
function settingLeaves(){
  const out = [];
  const walk = (o, pre) => { for(const k in o){ const key = pre ? pre+'.'+k : k, v = o[k];
    if(key==='ev' || key==='weather') continue;
    if(key==='dayMult' || Array.isArray(v) || v===null || typeof v!=='object') out.push(key); else walk(v, key) } };
  walk(SIM_DEFAULTS, '');
  return out;
}
// 使う設定：初期値に settings.js と、管理者が保存した値をかぶせたもの
function buildConfig(){
  const c = structuredClone(SIM_DEFAULTS);
  for(const key of settingLeaves()){ const v = setValue(key); if(v!==undefined) _set(c, key, v) }
  return c;
}
// イベントの参加率・向かい始め（決めた値があるものだけ。無ければ sim.js の evDefault）
function evSetting(name){
  const o = {};
  for(const fl of ['rate','lead']){ const v = setValue(`ev.${name}.${fl}`); if(v!==undefined) o[fl] = v }
  return o;
}
// 10分毎の入館者の書き換え：日付 → {時刻（分）: 人数}
const overSetting = () => setValue('over') ?? {};
