しろわに水族館 スタッフボード（デモ v2）

開き方：index.html をダブルクリック（Chrome / Edge 推奨・ネット接続は不要）

画面
  index.html  混雑マップ … 3F・2F・1F を横に並べて一画面で表示。エリア別推定人数（混んでいる順の一覧付き）、館内の推定人数、人員の過不足
  staff.html  人員配置   … 時間帯ごとの入館者数・館内推定・必要人数・配置人数・過不足

データ
  js/data-visitors.js  Excel「時間帯別入館者数」シートから自動生成した入館者数
  新しい Excel をもらったら： python tools/xlsx_to_js.py <Excelファイル>（要 pip install openpyxl）
  データにある日 → 「実績」
  ない日 → 「予測」＝ その月の平日平均 × 日の種類の係数（js/forecast.js）
    日の種類：平日／冬休み平日（12/24〜1/6の平日。年末年始を除く）／土曜／日曜／祝日／お盆・年末年始
             （祝日・振替休日は暦から自動判定。上部のプルダウンで手動変更も可。冬休み平日の配置人数は「平日」のパターン）
    予測の幅：過去データで予測を試したときの誤差から、10日に8日はこの範囲に入る幅を表示
    必要人数：予測日は「10日に8日足りる」水準（予測×約1.05）で計算。人員配置ページの設定で変更可

予測の精度を測り直す（Node.js が必要）
  python tools/xlsx_memo.py <Excelファイル>
  node tools/validate.js . tools/memo.json

推定の仮定（数字を変えるときはここ）
  平均滞在時間・1人で見られる来館者数・イベント時刻 … 人員配置ページ下の設定欄
  イベントの期間・曜日ごとの時刻（初期値）           … js/common.js の DEFAULTS.events
                                                   （体験の時刻は https://marine-world.jp/walletpass/taiken/ を反映）
  エリアの配分比率 w・目安人数 cap               … js/common.js の AREAS
  時間帯別の配置人数（初期値）                     … js/common.js の DEFAULTS.staffing
  マップ上のラベル位置                            … js/map.js の MAPS

画面で変えた設定はブラウザに保存されます。初期値に戻すときは人員配置ページの「設定を初期値に戻す」。
