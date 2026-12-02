// アプリの js/forecast.js・js/common.js をそのまま読み込んで検証する
const fs=require('fs'), vm=require('vm'), path=require('path');
const D=process.argv[2], memoFile=process.argv[3];
const memo=JSON.parse(fs.readFileSync(memoFile,'utf8'));   // Excel 日別シートのメモ（祝日・年末年始・お盆）
const src=['data-visitors.js','forecast.js','common.js'].map(f=>fs.readFileSync(path.join(D,'js',f),'utf8')).join('\n');
const tail = `
const R={};
DATE='2025-04-01'; applyHours();   // 学習データの年は 9:30〜17:30 営業。必要人数もその営業時間で比べる
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length, pct=v=>(100*v).toFixed(1)+'%';
// 1) 祝日判定とExcelのメモの一致
const memoType=s=>{const w=parseYmd(s).getDay(); if(w===6)return'土'; if(w===0)return'日'; if(MEMO[s]==='年末年始・お盆')return'特別'; if(MEMO[s]==='祝日')return'祝日'; if(isWinter(s))return'冬休み'; return'平日'};
const mism=TRAIN.filter(r=>r.t!==memoType(r.s)).map(r=>r.s+' 暦:'+r.t+' メモ:'+memoType(r.s));
R.calendar={mismatch:mism.length, examples:mism.slice(0,5), hol2026:[...jpHolidays(2026)].sort(), hol2027:[...jpHolidays(2027)].sort()};
// 2) 日合計：同じ週を除いて学習 → 予測
const cache={}; const fitW=wk=>cache[wk]||(cache[wk]=fitModel(wk));
const oldPred=(r)=>{ const kb=[0,6].includes(parseYmd(r.s).getDay())?'休日':'平日';
  const g=VISITORS.filter(v=>weekKey(v[0])!==r.wk && +v[0].slice(5,7)===r.m && v[1]===kb);
  return {tot:mean(g.map(v=>v[2].reduce((a,b)=>a+b,0))), E:VISITOR_HOURS.map((_,i)=>mean(g.map(v=>v[2][i])))} };
const newPred=(r)=>{ const md=fitW(r.wk); return {tot:predictTotal(md,r.m,r.t), E:predictHours(md,r.m,r.t)} };
const by={}; const hr={old:[],new:[]};
for(const r of TRAIN){ const o=oldPred(r), n=newPred(r); r._o=o; r._n=n;
  (by[r.t]=by[r.t]||{old:[],new:[]}); by[r.t].old.push(Math.abs(o.tot-r.y)/r.y); by[r.t].new.push(Math.abs(n.tot-r.y)/r.y);
  r.E.forEach((e,i)=>{ hr.old.push(Math.abs(o.E[i]-e)/e); hr.new.push(Math.abs(n.E[i]-e)/e) }) }
const all=k=>mean(Object.values(by).flatMap(v=>v[k]));
R.daily={old:pct(all('old')), new:pct(all('new')), byType:Object.fromEntries(Object.entries(by).map(([t,v])=>[t,{n:v.old.length,old:pct(mean(v.old)),new:pct(mean(v.new))}]))};
R.hourly={old:pct(mean(hr.old)), new:pct(mean(hr.new))};
// 3) 予測の幅：偶数週で幅を決めて奇数週で当たり具合を確認（逆も）
const half=(f)=>{ const cal=TRAIN.filter(f).map(r=>r.y/r._n.tot).sort((a,b)=>a-b); const q=p=>cal[Math.round(p*(cal.length-1))]; return {p10:q(.1),p80:q(.8),p90:q(.9)} };
const odd=r=>(+r.wk.split('-')[1])%2===1;
let inBand=0,under80=0,under90=0,nn=0;
for(const [calF,testF] of [[r=>!odd(r),odd],[odd,r=>!odd(r)]]){ const c=half(calF);
  for(const r of TRAIN.filter(testF)){ nn++; const p=r._n.tot; if(r.y>=p*c.p10&&r.y<=p*c.p90) inBand++; if(r.y<=p*c.p80) under80++; if(r.y<=p*c.p90) under90++ } }
R.band={calibration:calibration(), coverage_p10_p90:pct(inBand/nn), within_p80:pct(under80/nn), within_p90:pct(under90/nn)};
// 4) 人員への影響：実績の入館数で計算した必要人数 vs 予測で計算した必要人数（時間帯ごと）
function needsWith(E,scale){ getDay=()=>({E,scale,kubun:'休日',total:0}); _peakCache=null; return SLOT_HOURS.map(h=>slotStats(h).need) }
const methods={'旧方式':r=>[r._o.E,1],'新方式・中央値':r=>[r._n.E,1],'新方式・10日に8日':r=>[r._n.E,R.band.calibration.p80],'新方式・10日に9日':r=>[r._n.E,R.band.calibration.p90]};
const st={}; for(const k in methods) st[k]={slots:0,short:0,shortPeople:0,extra:0,bigShort:0};
for(const r of TRAIN){ const act=needsWith(r.E,1);
  for(const [k,f] of Object.entries(methods)){ const [E,s]=f(r), pl=needsWith(E,s);
    pl.forEach((p,i)=>{ const a=act[i], x=st[k]; x.slots++; if(p<a){x.short++; x.shortPeople+=a-p; if(a-p>=2)x.bigShort++} else x.extra+=p-a }) } }
R.staff=Object.fromEntries(Object.entries(st).map(([k,x])=>[k,{不足する時間帯:pct(x.short/x.slots), '2人以上不足':pct(x.bigShort/x.slots), 不足人数の平均:(x.shortPeople/x.slots).toFixed(2), 余る人数の平均:(x.extra/x.slots).toFixed(2)}]));
// 5) 具体例
R.examples=['2025-11-03','2025-11-24','2025-08-14','2026-01-12','2025-12-30','2025-08-16'].map(s=>{const r=TRAIN.find(x=>x.s===s);return {s,type:r.t,実績:r.y,旧:Math.round(r._o.tot),新:Math.round(r._n.tot)}});
JSON.stringify(R,null,1);`;
const ctx={console, structuredClone, MEMO:memo}; vm.createContext(ctx);
console.log(vm.runInContext(src+tail, ctx));
