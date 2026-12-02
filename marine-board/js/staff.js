/* =========================================================
   人員配置（staff.html）
   時間帯ごとに「必要人数（推定）」と「配置人数」を比べる
   ========================================================= */
function stats(){ return SLOT_HOURS.map(h=>({h, ...slotStats(h)})) }

function renderSummary(S){
  const short = S.filter(s=>s.placed<s.need);
  const worst = short.reduce((m,s)=>(s.need-s.placed)>(m?m.need-m.placed:0)?s:m, null);
  const sum = short.reduce((t,s)=>t+s.need-s.placed,0);
  $('#summary').innerHTML = `
    <div class="k ${short.length?'bad':''}"><div class="kl">人員が不足する時間帯</div><div class="kv num">${short.length}<small> / ${S.length}</small></div>
      <div class="ks">${short.length?short.map(s=>`${s.h}時台`).join('・'):'なし'}</div></div>
    <div class="k ${worst?'bad':''}"><div class="kl">最大の不足</div><div class="kv num">${worst?worst.need-worst.placed:0}<small>人</small></div>
      <div class="ks">${worst?`${worst.h}時台（${fmt(worst.needAt)}ごろ）`:'—'}</div></div>
    <div class="k"><div class="kl">不足の合計</div><div class="kv num">${sum}<small>人・時間</small></div><div class="ks">各時間帯の不足人数の合計</div></div>
    <div class="k"><div class="kl">配置パターン</div><div class="kv">${getDay().kubun}</div><div class="ks">${DAY_TYPE_LABEL[getDay().type]}。編集は${getDay().kubun}の全日に反映</div></div>`;
}

function renderCharts(S){
  const W=900,H=150,pl=44,pr=10,pt=10,pb=22, n=S.length, bw=(W-pl-pr)/n;
  const X=i=>pl+i*bw;
  // 1) 入館者数（棒）と館内推定人数（線）
  let mx=0; S.forEach(s=>mx=Math.max(mx,s.entries,s.occMax)); mx=Math.ceil(mx/500)*500||500;
  const Y=v=>pt+(1-v/mx)*(H-pt-pb);
  let a=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="入館者数と館内推定人数">`;
  for(let v=0;v<=mx;v+=mx/4) a+=`<line x1="${pl}" x2="${W-pr}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${pl-6}" y="${Y(v)+4}" text-anchor="end" class="tx">${num(v)}</text>`;
  S.forEach((s,i)=>{ a+=`<rect x="${X(i)+bw*.2}" y="${Y(s.entries)}" width="${bw*.6}" height="${Y(0)-Y(s.entries)}" class="b-in"/>`;
    a+=`<text x="${X(i)+bw/2}" y="${H-6}" text-anchor="middle" class="tx">${s.h}時</text>` });
  const t0=S[0].h*60;   // 横軸の左端（最初の時台の正時）
  let p=''; for(let t=OPEN;t<CLOSE;t+=10){ const x=pl+(t-t0)/(S.length*60)*(W-pl-pr); p+=`${p?'L':'M'}${x.toFixed(1)},${Y(occ(t)).toFixed(1)}` }
  a+=`<path d="${p}" class="l-occ"/>`;
  const xT=pl+(T-t0)/(S.length*60)*(W-pl-pr); a+=`<line x1="${xT}" x2="${xT}" y1="${pt}" y2="${H-pb}" class="nw"/>`;
  a+='</svg>';
  // 2) 必要人数と配置人数
  let m2=0; S.forEach(s=>m2=Math.max(m2,s.need,s.placed)); m2=Math.ceil((m2+2)/5)*5;
  const Y2=v=>pt+(1-v/m2)*(H-pt-pb);
  let b=`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="必要人数と配置人数">`;
  for(let v=0;v<=m2;v+=5) b+=`<line x1="${pl}" x2="${W-pr}" y1="${Y2(v)}" y2="${Y2(v)}" class="grid"/><text x="${pl-6}" y="${Y2(v)+4}" text-anchor="end" class="tx">${v}</text>`;
  S.forEach((s,i)=>{
    b+=`<rect x="${X(i)+bw*.2}" y="${Y2(s.placed)}" width="${bw*.6}" height="${Y2(0)-Y2(s.placed)}" class="b-pl"/>`;
    if(s.need>s.placed) b+=`<rect x="${X(i)+bw*.2}" y="${Y2(s.need)}" width="${bw*.6}" height="${Y2(s.placed)-Y2(s.need)}" class="b-short"/>`;
    b+=`<line x1="${X(i)+bw*.1}" x2="${X(i)+bw*.9}" y1="${Y2(s.need)}" y2="${Y2(s.need)}" class="l-need"/>`;
    b+=`<text x="${X(i)+bw/2}" y="${H-6}" text-anchor="middle" class="tx">${s.h}時</text>`;
  });
  b+=`<line x1="${xT}" x2="${xT}" y1="${pt}" y2="${H-pb}" class="nw"/></svg>`;
  $('#charts').innerHTML = `
    <div class="ch"><div class="ch-h"><b>来館</b><span class="lg"><i class="sw b-in"></i>入館者数（時間帯）<i class="sw l-occ"></i>館内の推定人数</span></div>${a}</div>
    <div class="ch"><div class="ch-h"><b>人員</b><span class="lg"><i class="sw b-pl"></i>配置人数<i class="sw l-need"></i>必要人数（推定）<i class="sw b-short"></i>不足</span></div>${b}</div>`;
}

function renderTable(S){
  const cur = slotOf(T);
  $('#tbl').innerHTML = `<table>
    <thead><tr><th>時間帯</th><th class="r">入館者数</th><th class="r">館内推定<br><small>最大</small></th><th class="r">必要人数<br><small>推定</small></th><th class="c">配置人数</th><th class="r">過不足</th><th>主な要因（必要人数が最大の時刻）</th></tr></thead>
    <tbody>${S.map((s,i)=>{
      const d = s.placed - s.need;
      const evs = todayEvents().flatMap(({e,times})=>times.filter(t=>t>=s.h*60&&t<(s.h+1)*60).map(t=>`${fmt(t)} ${e.name}`));
      const hot = ORDER.filter(a=>areaLevel(a,s.needAt)===3).map(a=>AREAS[a].short);
      const why = [...evs, hot.length?`混雑：${hot.join('・')}`:''].filter(Boolean).join(' / ');
      return `<tr class="${s.h===cur?'cur':''} ${d<0?'short':''}" data-slot="${s.h}">
        <td class="num">${fmt(slotRange(s.h)[0])}〜</td>
        <td class="r num">${s.entries!=null?num(s.entries)+(s.h>=17?'<small class="muted">（仮定）</small>':''):'—'}</td>
        <td class="r num">${num(s.occMax)}</td>
        <td class="r num">${s.need}</td>
        <td class="c"><span class="step"><button class="btn sq sm" data-dec="${i}" aria-label="${s.h}時台を1人減らす">−</button><b class="num">${s.placed}</b><button class="btn sq sm" data-inc="${i}" aria-label="${s.h}時台を1人増やす">＋</button></span></td>
        <td class="r num diff">${d<0?`${d}`:d>0?`+${d}`:'0'}</td>
        <td class="why">${why||'<span class="muted">—</span>'}</td></tr>`}).join('')}
    </tbody></table>`;
}

function renderSettings(){
  $('#settings').innerHTML = `
    <div class="set-grid">
      <label>平均滞在時間<span><input type="number" id="dwell" min="30" max="300" step="10" value="${CFG.dwell}"> 分</span></label>
      <label>1人で見られる来館者数<span><input type="number" id="perStaff" min="20" max="400" step="10" value="${CFG.perStaff}"> 人</span></label>
      <label>夜間営業日の夜の来館（日中の予測に対する割合・仮定）<span><input type="number" id="nightRate" min="0" max="200" step="5" value="${Math.round(CFG.nightRate*100)}"> %</span></label>
      <label>予測日の必要人数の水準<span><select id="plan">
        ${[['p50','予測どおり（中央値）'],['p80','10日に8日足りる（×'+calibration().p80.toFixed(2)+'）'],['p90','10日に9日足りる（×'+calibration().p90.toFixed(2)+'）']].map(([v,l])=>`<option value="${v}" ${CFG.plan===v?'selected':''}>${l}</option>`).join('')}
      </select></span></label>
    </div>
    <table class="evt"><thead><tr><th>イベント</th><th>エリア</th><th>時刻（${dateLabel(DATE)}）</th><th class="r">所要</th><th class="r">最低人員</th></tr></thead><tbody>
    ${CFG.events.map((e,i)=>{ const r=ruleIndex(e), R=e.sched[r];
      return `<tr><td>${e.name}</td><td>${ab(e.area,'ab xs')} ${AREAS[e.area].short}</td>
      <td class="times">${R && R.times.length ? R.times.map((t,j)=>`<input type="time" id="ev-${i}-${j}" value="${hhmm(t)}" data-e="${i}" data-r="${r}" data-j="${j}">`).join('')+` <small class="muted">${ruleLabel(R)}</small>`
                            : `<span class="muted">この日はなし</span>`}</td>
      <td class="r num">${e.dur}分</td><td class="r"><input type="number" class="sm" id="ms-${i}" data-ms="${i}" min="0" max="10" value="${e.minStaff}"> 人</td></tr>`}).join('')}
    </tbody></table>
    <div class="set-foot"><button class="btn" id="reset">設定を初期値に戻す</button>
      <span class="muted">配置人数・イベント時刻・滞在時間・対応人数をすべて初期値に戻します。イベント時刻の変更は、表示中の日と同じ期間の全日に反映されます。</span></div>`;
}

function render(){
  renderHeader();
  const S = stats();
  renderSummary(S); renderCharts(S); renderTable(S);
  if(!document.activeElement || !$('#settings').contains(document.activeElement)) renderSettings();
}

document.addEventListener('DOMContentLoaded', ()=>{
  initHeader('staff', render);
  $('#tbl').addEventListener('click', e=>{
    const b = e.target.closest('button');
    if(b && (b.dataset.inc||b.dataset.dec)){
      const i = +(b.dataset.inc ?? b.dataset.dec);
      addPlaced(SLOT_HOURS[i], b.dataset.inc!=null?1:-1);
      save(); render(); return;
    }
    const r = e.target.closest('[data-slot]'); if(r) setT(Math.max(OPEN, +r.dataset.slot*60));
  });
  $('#settings').addEventListener('change', e=>{
    const t = e.target;
    if(t.id==='dwell'||t.id==='perStaff'){ const v=+t.value; if(v>0){ CFG[t.id]=v; invalidate() } }
    if(t.id==='plan'){ CFG.plan=t.value; invalidate() }
    if(t.id==='nightRate'){ const v=+t.value; if(v>=0){ CFG.nightRate=v/100; invalidate() } }
    if(t.dataset.e!=null && t.value){ const [hh,mm]=t.value.split(':').map(Number); const ts=CFG.events[t.dataset.e].sched[t.dataset.r].times; ts[t.dataset.j]=hh*60+mm; ts.sort((x,y)=>x-y); invalidate() }
    if(t.dataset.ms!=null){ CFG.events[t.dataset.ms].minStaff = Math.max(0,+t.value||0) }
    save(); render();
  });
  $('#settings').addEventListener('click', e=>{ if(e.target.id==='reset'){ resetCfg(); invalidate(); renderSettings(); render() } });
  render();
});
