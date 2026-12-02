/* =========================================================
   混雑マップ（index.html）：3F・2F・1F を横に並べて一画面で表示
   MAPS の座標は元画像のピクセル位置：hx,hy,r=色の範囲 / cx,cy=ラベル位置
   ========================================================= */
const MAPS = {
  '3F':{img:'maps/3F.jpg', w:668, h:348, spots:[
    {a:'S',  hx:70, hy:170, r:110, cx:100, cy:228},
    {a:'A1', hx:380,hy:110, r:150, cx:300, cy:122},
    {a:'A2', hx:545,hy:195, r:90,  cx:555, cy:250},
  ]},
  '2F':{img:'maps/2F.jpg', w:668, h:430, spots:[
    {a:'S',  hx:70, hy:210, r:110, cx:100, cy:262},
    {a:'A8', hx:300,hy:125, r:100, cx:330, cy:150},
    {a:'A7', hx:440,hy:150, r:90,  cx:470, cy:172},
    {a:'A3', hx:455,hy:245, r:130, cx:460, cy:285},
    {a:'A10',hx:180,hy:290, r:70,  cx:215, cy:305},
  ]},
  '1F':{img:'maps/1F.jpg', w:668, h:448, spots:[
    {a:'S',  hx:70, hy:150, r:110, cx:100, cy:205},
    {a:'A9', hx:150,hy:100, r:90,  cx:205, cy:110},
    {a:'A6', hx:345,hy:65,  r:90,  cx:425, cy:30},
    {a:'A3', hx:380,hy:165, r:130, cx:395, cy:185},
    {a:'A5', hx:330,hy:205, r:80,  cx:262, cy:268},
    {a:'A4', hx:540,hy:330, r:200, cx:470, cy:418},
  ]},
};
const FLOORS = ['3F','2F','1F'];
let SEL = null;   // 選んだエリア（マップと一覧の両方で枠を付ける）

function renderKpi(){
  const h=slotOf(T), need=totalNeed(T), pl=placed(h), diff=pl-need, hot=ORDER.filter(a=>areaLevel(a)===3), pk=peak();
  const nx=nextEvents(T,1)[0];
  $('#kpi').innerHTML = `
    <div class="k"><div class="kl">館内の推定人数</div><div class="kv num">${num(occ(T))}<small>人</small></div><div class="ks">本日最大 ${num(pk.v)}人（${fmt(pk.t)}）</div></div>
    <div class="k ${diff<0?'bad':''}"><div class="kl">人員（配置 / 必要）</div><div class="kv num">${pl}<small> / ${need}人</small></div><div class="ks">${diff<0?`<b>${-diff}人不足</b>`:diff>0?`${diff}人余裕`:'過不足なし'}${getDay().kind==='予測'&&CFG.plan!=='p50'?`（${CFG.plan==='p80'?'10日に8日':'10日に9日'}足りる水準）`:''}</div></div>
    <div class="k ${hot.length?'bad':''}"><div class="kl">混雑エリア</div><div class="kv num">${hot.length}<small>か所</small></div><div class="ks">${hot.length?hot.map(a=>AREAS[a].short).join('・'):'なし'}</div></div>
    <div class="k"><div class="kl">次のイベント</div>
      ${nx?`<div class="kv num">${fmt(nx.st)}<small> ${nx.st<=T?'実施中':`あと${nx.st-T}分`}</small></div><div class="ks">${ab(nx.e.area,'ab xs')} ${nx.e.name}</div>`
          :`<div class="kv">—</div><div class="ks">本日は終了</div>`}</div>`;
}

function floorHead(f){
  const lv=MAPS[f].spots.map(s=>areaLevel(s.a)), n3=lv.filter(x=>x===3).length, n2=lv.filter(x=>x===2).length;
  const ppl=MAPS[f].spots.filter(s=>s.a!=='S').reduce((t,s)=>t+areaPeople(s.a),0);
  return `<div class="fh"><b class="num">${f}</b><span class="num">${num(ppl)}人</span>
    ${n3?`<i class="pill3">混雑 ${n3}</i>`:''}${n2?`<i class="pill2">やや混雑 ${n2}</i>`:''}${!n3&&!n2?'<i class="pill1">通常</i>':''}</div>`;
}

function mapHTML(f){
  const M=MAPS[f];
  let o=`<div class="map" style="--ar:${M.w/M.h}"><img src="${M.img}" alt="${f}フロアマップ" width="${M.w}" height="${M.h}">`;
  for(const s of M.spots) o+=`<div class="halo lv${areaLevel(s.a)}" style="left:${s.hx/M.w*100}%;top:${s.hy/M.h*100}%;width:${s.r*2/M.w*100}%"></div>`;
  for(const s of M.spots){
    const L=areaLevel(s.a);
    o+=`<button class="chip lv${L} ${SEL===s.a?'sel':''}" data-area="${s.a}" style="left:${s.cx/M.w*100}%;top:${s.cy/M.h*100}%"
      title="${AREAS[s.a].name}：${num(areaPeople(s.a))}人・${LV[L-1]}">${ab(s.a,'ab xs')}<span class="cn num">${num(areaPeople(s.a))}</span></button>`;
  }
  return o+'</div>';
}

function render(){
  renderHeader(); renderKpi();
  $('#floors').innerHTML = FLOORS.map(f=>`<div class="a-card">${floorHead(f)}${mapHTML(f)}</div>`).join('');
  $('#strip').innerHTML = [...ORDER].sort((x,y)=>areaRatio(y)-areaRatio(x)).map(a=>{const L=areaLevel(a);return `
    <button class="a-cell lv${L} ${SEL===a?'sel':''}" data-area="${a}" title="${AREAS[a].name}">
      <div>${ab(a,'ab xs')} ${AREAS[a].short}</div>
      <div class="num big2">${num(areaPeople(a))}<small>人</small></div>
      <div class="num muted">${Math.round(areaRatio(a)*100)}%・推奨${areaNeed(a)}人</div></button>`}).join('');
}

document.addEventListener('DOMContentLoaded', ()=>{
  initHeader('map', render);
  document.addEventListener('click', e=>{
    const c=e.target.closest('[data-area]'); if(!c) return;
    SEL = SEL===c.dataset.area ? null : c.dataset.area;   // もう一度押すと解除
    render();
  });
  render();
});
