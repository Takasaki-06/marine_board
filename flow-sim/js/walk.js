/* =========================================================
   見せ方：計算（sim.js）の動きのログどおりに、一人ずつ地図の上に置く
   ・通路を歩いている人：地図から読み取った通路の形（js/walkdata.js）の上を、計算どおりの速さで進む。
     通路の中では左右に広がるが、壁までの距離より外には出ない
   ・通路の端で止まっている人（先が混んで進めない・エリアに入れない）：端から後ろへ詰まって並ぶ
   ・エリアに着いた人：通路の点から、壁を避ける道で立つ所まで歩き、その場で少し動く。出るときは逆
   ・階段・エレベーターの中は見えない
   座標は地図画像のピクセル位置。?debug を付けて開くと通路が表示される
   ========================================================= */

const _p = [null, 0, 0];
const SPEED_PX = () => SIMC.walk.speed/WALKDATA.mPerPx;     // 歩く速さ（px/分）
// 点列の長さを測っておく
function geoOf(pts, cl){
  const cum = [0];
  for(let k=1;k<pts.length;k++) cum.push(cum[k-1]+Math.hypot(pts[k][0]-pts[k-1][0], pts[k][1]-pts[k-1][1]));
  return {pts, cl, cum, L:cum[cum.length-1]};
}
const EGEO = GE.map(e => e.link ? null : geoOf(e.pts, e.cl));
const SGEO = STOP_LIST.map(a => { const s = WALKDATA.stops[a];
  return {f:s.f, paths:s.paths.map(p=>{ const q = []; for(let k=0;k<p.length;k+=2) q.push([p[k], p[k+1]]); return geoOf(q, null) })} });
// 点列の始めから s（px）の位置。lane（-1〜1）で左右にずらす（壁までの距離の内側）
function along(g, s, lane){
  const {pts, cum, cl} = g; let k = 0;
  if(pts.length<2){ _p[1] = pts[0][0]; _p[2] = pts[0][1]; return _p }
  s = Math.max(0, Math.min(g.L, s));
  while(k<pts.length-2 && cum[k+1]<s) k++;
  const l = cum[k+1]-cum[k] || 1, t = (s-cum[k])/l;
  const dx = (pts[k+1][0]-pts[k][0])/l, dy = (pts[k+1][1]-pts[k][1])/l;
  let off = 0;
  if(lane && cl){ const c = cl[k]+(cl[k+1]-cl[k])*t; off = lane*Math.max(0, c-2.5)*.8 }
  _p[1] = pts[k][0]+(pts[k+1][0]-pts[k][0])*t-dy*off; _p[2] = pts[k][1]+(pts[k+1][1]-pts[k][1])*t+dx*off;
  return _p;
}
function queuePoint(rank, i){
  let d = rank*.9, lane = OFF[2*i]*6;
  if(d>QLEN){ lane *= 1+(d-QLEN)/60; d = QLEN-(d-QLEN)%30 }     // 線より長い列は先で膨らむ
  let s = QSEG[QSEG.length-1]; for(const x of QSEG) if(d<=x.a+x.l){ s = x; break }
  const u = d-s.a;
  _p[0] = '3F'; _p[1] = s.x0+s.dx*u-s.dy*lane; _p[2] = s.y0+s.dy*u+s.dx*lane; return _p;
}

// 時刻 x（T0 からの分）の人 i の位置。返り値：[フロア, x, y] または null（見えない）
function personAt(i, x){
  const R = RES, a = R.segStart[i], b = R.segStart[i+1];
  if(a===b) return null;
  let lo = a, hi = b-1, j = -1;
  while(lo<=hi){ const mid = (lo+hi)>>1; if(R.segT0[mid]<=x){ j = mid; lo = mid+1 } else hi = mid-1 }
  if(j<0) return null;                                    // まだ来ていない
  const code = R.segCode[j], t0 = R.segT0[j], t1 = R.segT1[j], tn = j+1<b ? R.segT0[j+1] : Infinity;
  const h = hash(i*17+j);
  if(code<0){                                             // 通路
    const de = -code-1, e = de>>1, g = EGEO[e]; if(!g) return null;
    let s;
    if(x<t1 && t1>t0) s = (x-t0)/(t1-t0)*g.L;
    else { const wait = Math.min(1, (x-t1)/2); s = g.L-((h&1023)/1024)*Math.min(g.L*.6, 5+30*wait) }   // 端で詰まって並ぶ
    if(de&1) s = g.L-s;
    const ramp = Math.min(1, s/8, (g.L-s)/8);
    along(g, s, OFF[2*i]*Math.max(.15, ramp)); _p[0] = GE[e].f; return _p;
  }
  if(code===N_OUT) return null;
  if(code===N_Q){                                         // ショーの待ち列：列の頭から自分の位置まで進む
    const m0 = Math.max(0, Math.min(R.M-1, Math.floor(x))), m1 = Math.min(R.M-1, m0+1), fr = x-m0;
    const r0 = R.qrank[m0*R.N+i], r1 = ((R.pos[m1*R.N+i]&31)===N_Q || (R.pos[m1*R.N+i]&31)===N_QX) ? R.qrank[m1*R.N+i] : r0;
    const r = r0+(r1-r0)*fr;
    return queuePoint(r*Math.min(1, (x-t0)/.5), i);
  }
  // 立ち寄り先：通路の点 → 立つ所（入るとき）、立つ所 → 通路の点（出るとき）
  const S = SGEO[code], g = S.paths[h % S.paths.length], sp = SPEED_PX();
  const dIn = Math.min(g.L/sp, (Math.min(tn, x+60)-t0)/3), dOut = isFinite(tn) ? Math.min(g.L/sp, (tn-t0)/3) : 0;
  let s = 0;
  if(x<t0+dIn) s = g.L*(1-(x-t0)/dIn);
  else if(x>tn-dOut) s = g.L*(x-(tn-dOut))/dOut;
  along(g, s, 0); _p[0] = S.f;
  if(s===0){                                              // その場で少し動く（止まっている人・ショーを見ている人は動かない）
    const c = R.pos[Math.max(0, Math.min(R.M-1, Math.floor(x)))*R.N+i];
    if(!(c&32) && !(code===STOP_LIST.indexOf('S') && c&64)){
      const w1 = .35+(h&255)/255*.5, w2 = .3+((h>>>8)&255)/255*.5, ph = (h>>>16)/65536*6.28;
      _p[1] += Math.sin(x*w1+ph)*2; _p[2] += Math.cos(x*w2+ph*1.3)*2 }
  }
  return _p;
}
