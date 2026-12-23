/* Firebase のプロジェクトの値（Firebase コンソール → プロジェクトの設定 → マイアプリ に出るもの）
   ・ここが空の間は、ログインも共有の設定も使わず、js/settings.js の値だけで動く
   ・この値は公開されてもよいもの（パスワードではない）。書き込みの制限は firebase/firestore.rules が行う
   ・手順は firebase/SETUP.txt */
const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: '',
};
