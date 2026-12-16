/* =========================================================
   設定項目の一覧と、アプリの設定値（js/settings.js）の当てはめ
   ・SETTINGS は設定項目の一覧（棚卸し用。tools/settings_inventory.js が CSV にする）
     キーは設定（SIMC）の中の場所。'*' は「立ち寄り先ごと」「イベントごと」などの繰り返し
   ・SIM_DEFAULTS に項目を足したら、ここにも1行足す
   ・settings.js の後、sim.js の前に読み込む
   ========================================================= */
const SETTINGS = [
  {key:'mult',           card:'基本',                 label:'入館者数の倍率（すべての日）', unit:'倍'},
  {key:'seed',           card:'基本',                 label:'乱数の種（変えると別の1日になる）'},
  {key:'dayMult',        card:'来館が増える・減る日', label:'日付ごとの入館の倍率と理由'},
  {key:'walk.speed',     card:'通路を歩く',           label:'空いているときの歩く速さ', unit:'m/分'},
  {key:'walk.jam',       card:'通路を歩く',           label:'通路に入れる上限の密度', unit:'人/㎡'},
  {key:'rain.area',      card:'雨の日',               label:'外のエリア'},
  {key:'rain.visit',     card:'雨の日',               label:'そのエリアに立ち寄る人', unit:'%', pct:1},
  {key:'rain.cap',       card:'雨の日',               label:'目安人数（屋根の下に固まる）', unit:'%', pct:1},
  {key:'rain.width',     card:'雨の日',               label:'アイランドの通路の幅', unit:'%', pct:1},
  {key:'rain.dwell',     card:'雨の日',               label:'室内の展示の滞在', unit:'倍'},
  {key:'pool.seats',     card:'ショープール',         label:'席数', unit:'人'},
  {key:'pool.open',      card:'ショープール',         label:'開場（開始の何分前）', unit:'分'},
  {key:'pool.admit',     card:'ショープール',         label:'1分に入場できる人数', unit:'人'},
  {key:'pool.front',     card:'ショープール',         label:'入口前に並べる人数', unit:'人'},
  {key:'pool.spill',     card:'ショープール',         label:'並びきれない列のはみ出し先'},
  {key:'pool.release',   card:'ショープール',         label:'終了後の退場にかかる時間', unit:'分'},
  {key:'ev.*.rate',      card:'ショー・イベント',     label:'参加率', unit:'%', pct:1},
  {key:'ev.*.lead',      card:'ショー・イベント',     label:'向かい始め（開始の何分前）', unit:'分'},
  {key:'meal.share',     card:'昼食（レストラン）',   label:'レストランに寄る人', unit:'%', pct:1},
  {key:'meal.at',        card:'昼食（レストラン）',   label:'いちばん多い時刻', unit:'時刻', time:1},
  {key:'meal.spread',    card:'昼食（レストラン）',   label:'時刻のばらつき', unit:'分'},
  {key:'route',          card:'順路と立ち寄り先',     label:'順路（回る順番・入れる立ち寄り先）'},
  {key:'stops.*.dwell',  card:'順路と立ち寄り先',     label:'平均滞在', unit:'分'},
  {key:'stops.*.visit',  card:'順路と立ち寄り先',     label:'立ち寄る', unit:'%', pct:1},
  {key:'stops.*.flow',   card:'順路と立ち寄り先',     label:'1分に入れる', unit:'人'},
  {key:'cap.*',          card:'エリアの目安人数',     label:'目安人数', unit:'人'},
  {key:'over',           card:'10分毎の入館者',       label:'10分毎の入館者の書き換え（日付ごと）'},
];

/* ---------- 設定値の当てはめ ---------- */
const _segs = k => String(k).split('.');
// 指定（'*' 可）がキーそのもの、またはキーの上の階層に当たるか（'pool' は 'pool.seats' に当たる）
const _hit = (pat, key) => { const p = _segs(pat), k = _segs(key); return p.length<=k.length && p.every((s,i)=>s==='*' || s===k[i]) };
// 細かい指定ほど強い（'*' より名前、上の階層より下の階層）
const _spec = pat => _segs(pat).reduce((s,x)=>s+(x==='*'?1:2), 0);
const _get = (o, k) => _segs(k).reduce((x,p)=>x?.[p], o);
function _set(o, k, v){ const ps = _segs(k), last = ps.pop(); ps.reduce((x,p)=>x[p] ??= {}, o)[last] = v }

// settings.js に書いた値：いちばん細かく当たる指定（pool: {seats:…} のような入れ子はその中を見る）。無ければ undefined
function setValue(key){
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
// 使う設定：初期値に settings.js の値をかぶせたもの
function buildConfig(){
  const c = structuredClone(SIM_DEFAULTS);
  for(const key of settingLeaves()){ const v = setValue(key); if(v!==undefined) _set(c, key, v) }
  return c;
}
// イベントの参加率・向かい始め（settings.js に書いたものだけ。無ければ sim.js の evDefault）
function evSetting(name){
  const o = {};
  for(const fl of ['rate','lead']){ const v = setValue(`ev.${name}.${fl}`); if(v!==undefined) o[fl] = v }
  return o;
}
// 10分毎の入館者の書き換え：日付 → {時刻（分）: 人数}
const overSetting = () => setValue('over') ?? {};
