/* 設定の棚卸し用の一覧を CSV で出す（Excel で開ける）
   使い方（flow-sim フォルダで）：node tools/settings_inventory.js [出力先]
   出力先を省くと settings_inventory.csv
   ・立ち寄り先・エリア・イベントごとの項目は1行ずつに展開する
   ・「今の値」は js/settings.js を当てはめた値。変える値が決まったら「新しい値（記入用）」に書き、
     js/settings.js の SETTINGS_VALUES に 'キー': 値 で写す（% の項目は 0〜1、時刻は 0時からの分で書く） */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({console, structuredClone});
for(const f of ['data-visitors','forecast','base','walkdata','settings','settings-def','sim'])
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f+'.js'), 'utf8'), ctx, {filename:f+'.js'});
const [SETTINGS, SIM_DEFAULTS, SIMC, STOPS, STOP_LIST, AREAS, EVENTS, evDefault, evSetting, setValue] =
  vm.runInContext('[SETTINGS, SIM_DEFAULTS, SIMC, STOPS, STOP_LIST, AREAS, EVENTS, evDefault, evSetting, setValue]', ctx);

const get = (o, k) => k.split('.').reduce((x,p)=>x?.[p], o);
const show = (s, v) => {
  if(v===undefined) return '';
  if(s.pct && typeof v==='number') return Math.round(v*100);
  if(s.time && typeof v==='number') return `${Math.floor(v/60)}:${String(v%60).padStart(2,'0')}`;
  if(typeof v==='string' && AREAS[v]) return `${v}（${AREAS[v].name}）`;
  if(Array.isArray(v)) return v.join('→');
  if(v && typeof v==='object') return Object.keys(v).length ? JSON.stringify(v) : '（なし）';
  return v;
};
const rows = [];
for(const s of SETTINGS){
  let items;   // [キー, 項目, 初期値, 今の値]
  if(s.key.startsWith('stops.*'))
    items = STOP_LIST.map(a=>{ const k = s.key.replace('*',a); return [k, `${STOPS[a].name}：${s.label}`, get(SIM_DEFAULTS,k), get(SIMC,k)] });
  else if(s.key==='cap.*')
    items = Object.keys(SIM_DEFAULTS.cap).filter(z=>z!=='S').map(z=>[`cap.${z}`, `${AREAS[z].name}：${s.label}`, SIM_DEFAULTS.cap[z], SIMC.cap[z]]);
  else if(s.key.startsWith('ev.*')){
    const fl = s.key.split('.')[2], seen = new Set();
    items = EVENTS.filter(e=>!seen.has(e.name) && seen.add(e.name)).map(e=>{ const d = evDefault(e)[fl];
      return [`ev.${e.name}.${fl}`, `${e.name}：${s.label}`, d, evSetting(e.name)[fl] ?? d] });
  }
  else if(s.key==='over') items = [[s.key, s.label, {}, setValue('over') ?? {}]];
  else items = [[s.key, s.label, get(SIM_DEFAULTS, s.key), get(SIMC, s.key)]];
  for(const [key, label, def, cur] of items){
    const a = show(s, def), b = show(s, cur);
    rows.push([key, s.card, label, s.unit || '', a, b, a===b ? '' : '変更あり', '']);
  }
}
const esc = v => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g,'""')}"` : t };
const out = process.argv[2] || 'settings_inventory.csv';
fs.writeFileSync(out, '﻿' + [['キー','分類','項目','単位','アプリの初期値','今の値','settings.js','新しい値（記入用）'], ...rows]
  .map(r=>r.map(esc).join(',')).join('\r\n') + '\r\n');
console.log(`${rows.length} 行 → ${out}`);
