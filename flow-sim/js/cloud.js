/* =========================================================
   Firebase：みんなで使う設定値の読み書きと、管理者の Google ログイン
   ・設定値は Firestore の config/flow-sim（1つの文書）。誰でも読めるが、書けるのは管理者だけ
   ・管理者かどうかは Firestore のルール（firebase/firestore.rules）が判定する。
     この画面での判定は「設定画面を出すかどうか」だけで、守りにはならない
   ・つながらないときは、前に読んだ値（無ければ js/settings.js の値）のまま動く
   app.js の後に読み込む
   ========================================================= */
// state：off（未設定）・loading・out（ログインしていない）・checking・denied（管理者でない）・admin・error
const Cloud = {state:'loading', email:'', rev:0, values:{}, error:''};
const cloud = (()=>{
  const VER = '12.8.0', STALE = 5*60*1000;
  // 開発用：パソコンの中の Firebase エミュレーターにつなぐ（localhost で ?emu を付けたときだけ）
  const EMU = ['localhost','127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');
  const CFG = EMU ? {apiKey:'demo', authDomain:'localhost', projectId:'demo-flow-sim'} : FIREBASE_CONFIG;
  const enabled = !!(CFG.apiKey && CFG.projectId);
  let A, F, auth, db, ref, unsub, last = 0, seq = 0;
  const set = o => { Object.assign(Cloud, o); onCloudChange() };

  // 読んだ設定値を使う。控えはブラウザに残す
  function take(rev, values){
    const changed = rev!==Cloud.rev || JSON.stringify(values)!==JSON.stringify(Cloud.values);
    Cloud.rev = rev; Cloud.values = values;
    try{ localStorage.setItem(SHARED_KEY, JSON.stringify({rev, values})) }catch(e){}
    if(changed) onSharedChange();
  }
  async function pull(){
    const s = await F.getDoc(ref), d = s.exists() ? s.data() : {};
    last = Date.now(); take(d.rev || 0, d.values || {});
  }
  const pullQuiet = () => pull().catch(e=>console.warn('設定値を読めませんでした。手元の値で続けます', e));

  async function onUser(u){
    const n = ++seq;
    if(!u) return set({state:'out', email:''});
    set({state:'checking', email:u.email || '', error:''});
    try{
      const s = await F.getDoc(F.doc(db, 'admins', u.email));
      if(n===seq) set({state: s.exists() ? 'admin' : 'denied'});
    }catch(e){ if(n===seq) set(e.code==='permission-denied' ? {state:'denied'} : {state:'error', error:'管理者かどうかを確認できませんでした。通信の状態を確かめてください。'}) }
  }

  async function start(){
    if(!enabled) return set({state:'off'});
    set({state:'loading', error:''});
    try{
      const at = n => import(`https://www.gstatic.com/firebasejs/${VER}/firebase-${n}.js`);
      const [app, a, f] = await Promise.all([at('app'), at('auth'), at('firestore-lite')]);
      if(!auth){
        const x = app.initializeApp(CFG); A = a; F = f; auth = A.getAuth(x); db = F.getFirestore(x);
        if(EMU){ A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings:true}); F.connectFirestoreEmulator(db, '127.0.0.1', 8080) }
        ref = F.doc(db, 'config', 'flow-sim');
      }
    }catch(e){ console.warn(e); return set({state:'error', error:'Firebase につながりませんでした。通信の状態を確かめてください。'}) }
    pullQuiet();
    unsub?.(); unsub = A.onAuthStateChanged(auth, onUser);
  }
  // 開きっぱなしの画面も、見直したときに新しい設定値にする
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && ref && Date.now()-last>STALE) pullQuiet() });

  const LOGIN_ERR = {
    'auth/popup-blocked':'ログインの画面がブラウザに止められました。ポップアップを許可してください。',
    'auth/unauthorized-domain':'この場所（ドメイン）からのログインが許可されていません。Firebase の「承認済みドメイン」に追加してください。',
    'auth/operation-not-supported-in-this-environment':'ファイルを直接開いた画面ではログインできません。Web サーバー（http:// か https://）で開いてください。',
    'auth/operation-not-allowed':'Firebase で Google ログインが有効になっていません。',
    'auth/network-request-failed':'通信できませんでした。',
  };
  return {
    enabled, start, pull,
    async login(){
      set({error:''});
      const p = new A.GoogleAuthProvider(); p.setCustomParameters({prompt:'select_account'});
      try{ await A.signInWithPopup(auth, p) }
      catch(e){ if(!['auth/popup-closed-by-user','auth/cancelled-popup-request'].includes(e.code)) set({error: LOGIN_ERR[e.code] || `ログインできませんでした（${e.code || e.message}）`}) }
    },
    logout: () => A.signOut(auth),
    // 管理者の一覧・追加・取り消し（できるのは管理者だけ。判定は Firestore のルール）
    async admins(){
      const s = await F.getDocs(F.collection(db, 'admins'));
      return s.docs.map(d=>({email:d.id, name:String(d.data().name || ''), addedBy:d.data().addedBy || ''})).sort((a,b)=>a.email.localeCompare(b.email));
    },
    addAdmin: (email, name) => F.setDoc(F.doc(db, 'admins', email), {name, addedBy:Cloud.email, addedAt:F.serverTimestamp()}),
    removeAdmin: email => F.deleteDoc(F.doc(db, 'admins', email)),
    // 保存：読んだ後にほかの管理者が保存していたら、上書きせずに 'conflict'
    async save(values){
      const rev = Cloud.rev;
      await F.runTransaction(db, async tx=>{
        const s = await tx.get(ref), cur = s.exists() ? s.data().rev : 0;
        if(cur!==rev) throw Object.assign(new Error('conflict'), {code:'conflict'});
        tx.set(ref, {rev:rev+1, values, updatedAt:F.serverTimestamp()});
      });
      last = Date.now(); take(rev+1, values);
    },
  };
})();
