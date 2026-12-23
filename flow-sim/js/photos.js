/* =========================================================
   メモの写真の保存（IndexedDB）
   写真は大きいので localStorage（約5MB まで）には入れず、ブラウザの IndexedDB に入れる。
   メモ（localStorage）には写真の id だけを持たせる：memo.photos = ['id', …]
   ========================================================= */
const PH_DB = 'flow-sim-photos', PH_STORE = 'photos';
const PH_MAX = 1600, PH_Q = 0.85;   // 保存する写真の長辺（px）と JPEG の画質。スマホの写真をそのまま入れると容量を食うため縮める

let _phDb = null;
function phDb(){
  return _phDb ||= new Promise((ok, ng)=>{
    const r = indexedDB.open(PH_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(PH_STORE, {keyPath:'id'});
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  });
}
async function phTx(mode, fn){
  const db = await phDb();
  return new Promise((ok, ng)=>{ const tx = db.transaction(PH_STORE, mode), st = tx.objectStore(PH_STORE);
    let out; const r = fn(st); if(r) r.onsuccess = () => { out = r.result };
    tx.oncomplete = () => ok(out); tx.onerror = () => ng(tx.error); tx.onabort = () => ng(tx.error) });
}
const phId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const phPut = list => phTx('readwrite', st => { for(const p of list) st.put({id:p.id, blob:p.blob, at:p.at}) });
const phDel = ids => ids.length ? phTx('readwrite', st => { for(const id of ids) st.delete(id) }) : Promise.resolve();
const phGet = id => phTx('readonly', st => st.get(id));

// 表示用の URL（一度読んだ写真は覚えておく）
const _phUrl = new Map();
async function phUrl(id){
  if(_phUrl.has(id)) return _phUrl.get(id);
  const p = await phGet(id).catch(()=>null); if(!p) return null;
  const u = URL.createObjectURL(p.blob); _phUrl.set(id, u); return u;
}
function phForget(ids){ for(const id of ids){ const u = _phUrl.get(id); if(u){ URL.revokeObjectURL(u); _phUrl.delete(id) } } }

// 写真を長辺 PH_MAX まで縮めて JPEG にする（縮められない形式はそのまま）
async function phShrink(file){
  try{
    const bmp = await createImageBitmap(file, {imageOrientation:'from-image'});
    const k = Math.min(1, PH_MAX/Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width*k); c.height = Math.round(bmp.height*k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    return await new Promise(ok=>c.toBlob(b=>ok(b || file), 'image/jpeg', PH_Q));
  }catch(e){ return file }
}

// 画面にある <img data-ph="id"> に写真を入れる
function phFill(root=document){
  root.querySelectorAll('img[data-ph]:not([src])').forEach(async img=>{ const u = await phUrl(img.dataset.ph); if(u) img.src = u; else img.closest('.ph')?.classList.add('gone') });
}
