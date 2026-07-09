# アーキテクチャ

## 方針

MVPでは静的配信可能なクライアント完結構成を採用しました。計算ロジックをUIから分離し、バックエンドを追加するときにも計算ルールを移植しやすくしています。

```mermaid
flowchart LR
  User[利用者] --> UI[index.html / app.js]
  UI --> Domain[domain.js\n正規化・期間付き収支・年次試算]
  UI --> StorageModule[storage.js\n保存契約・IndexedDB・移行・破損ガード]
  Domain --> UI
  StorageModule <--> Storage[(IndexedDB / Local Storage\nschemaVersion付き匿名MVP保存)]
  UI --> View[サマリー・SVGグラフ・収支表]
  Tests[node:test] --> Domain
  Check[npm run check] --> Tests
  Check --> Static[静的構成・セキュリティ検査]
  Server[scripts/serve.js] --> Headers[CSP / security headers]
```

## 処理フロー

```mermaid
sequenceDiagram
  actor User as 利用者
  participant UI as app.js
  participant Store as Local Storage
  participant Domain as domain.js
  participant DOM as 画面

  UI->>Store: 保存済みデータを取得
  UI->>UI: サイズ上限・JSON破損・schemaVersionを確認
  UI->>Store: 旧lifeplan-mvp-v1があれば一度だけ移行
  UI->>Domain: normalizePlan(plan)
  Domain-->>UI: 正規化済みプラン
  UI->>Domain: simulatePlan(plan)
  Domain-->>UI: 年次行と集計指標
  UI->>DOM: DOM APIとtextContentで描画
  User->>UI: シナリオ名、前提、期間付き収支、イベントを変更
  UI->>Store: サイズ上限内なら保存エンベロープを自動保存
  UI->>Domain: 再試算
  UI->>DOM: 結果を即時更新
  User->>UI: 端末内データを全削除
  UI->>Store: 新旧localStorageキーを削除
```

## データモデル

金額はすべて万円、率はパーセントで保持します。
UI、保存復元、試算はいずれも `normalizePlan` を通し、`PLAN_LIMITS` の境界内に丸めます。現在の上限は、金額 `0` から `100000` 万円、イベント金額 `-100000` から `100000` 万円、試算期間 `5` から `50` 年、率 `-20` から `20` パーセント、イベント最大 `30` 件、期間付き収支最大 `20` 件です。非数値、`NaN`、`Infinity` は画面や試算行に出さず、既定値または境界値に正規化します。

Phase 1以降の保存データは `schemaVersion: 1` のエンベロープで保持します。保存単位は匿名MVPの世帯とシナリオ配列で、計算入力は各Scenarioの `plan` に入ります。

```js
{
  schemaVersion: 1,
  appVersion: "0.1.0",
  createdAt: "ISO-8601",
  updatedAt: "ISO-8601",
  currencyUnit: "JPY_10000",
  household: { id: "household-default", name: "匿名世帯" },
  activeScenarioId: "scenario-default",
  scenarios: [
    {
      id: "scenario-default",
      name: "基本プラン",
      plan: {},
      createdAt: "ISO-8601",
      updatedAt: "ISO-8601"
    }
  ]
}
```

`plan` は既存互換の `annualIncome` / `annualExpenses` をベース収支として保持し、追加で `recurringItems` を持てます。期間付き収支は `type: "income" | "expense"`、開始年、終了年、年額、成長率で表し、対象年の年次収入または生活支出へ合算します。開始年より終了年が前の旧データや破損データは、開始年単年の項目として安全に正規化します。

`src/storage.js` はIndexedDBの `lifeplan-simulator/save-data` を優先し、利用できない場合はlocalStorageの新キー `lifeplan-local-v1` にフォールバックします。旧キー `lifeplan-mvp-v1` だけが存在する場合は、読み込み時に `schemaVersion: 1` へ移行し、成功後に旧キーを削除します。新形式の破損JSONとサイズ超過は削除して初期化し、未知の `schemaVersion` や `currencyUnit` は内容を壊さず初期表示と明確な状態メッセージを返します。平文JSON、暗号化JSON、CSV、印刷は利用者の明示操作だけで生成され、外部送信はしません。

```mermaid
erDiagram
  SAVE_DATA ||--|| HOUSEHOLD : owns
  SAVE_DATA ||--o{ SCENARIO : contains
  SCENARIO ||--|| PLAN : wraps
  PLAN ||--o{ LIFE_EVENT : contains
  PLAN ||--o{ RECURRING_ITEM : contains
  PLAN ||--o{ LIABILITY : contains
  LIABILITY ||--o{ RATE_SCHEDULE : contains
  PLAN ||--|{ CASHFLOW_ROW : generates

  SAVE_DATA {
    number schemaVersion
    string appVersion
    string currencyUnit
    string activeScenarioId
  }
  HOUSEHOLD {
    string id
    string name
  }
  SCENARIO {
    string id
    string name
    string createdAt
    string updatedAt
  }
  PLAN {
    number initialAssets
    number annualIncome
    number annualExpenses
    number years
    number incomeGrowthRate
    number inflationRate
    number investmentReturnRate
    number currentAge
    number retirementAge
    number pensionStartAge
    number pensionAnnualAmount
  }
  RECURRING_ITEM {
    string id
    string type
    string name
    number startYear
    number endYear
    number annualAmount
    number growthRate
  }
  LIABILITY {
    string id
    string type
    number principal
    string borrowedYearMonth
    number termYears
    string repaymentMethod
    number annualRate
  }
  RATE_SCHEDULE {
    string fromYearMonth
    number annualRate
  }
  LIFE_EVENT {
    string id
    number year
    string name
    number amount
  }
  CASHFLOW_ROW {
    number year
    number income
    number expenses
    number eventAmount
    number liabilityPayment
    number investmentGain
    number netCashflow
    number closingAssets
    number closingDebt
    number netWorth
  }
```

## 年次計算

```mermaid
flowchart TD
  Start[期首資産] --> Return[運用益 = 期首資産 x 利回り]
  Income[収入 = 初年度収入 x 収入成長率 + 期間付き収入] --> Net
  Expense[生活支出 = 初年度支出 x 物価上昇率 + 期間付き支出] --> Net
  Event[当年イベント金額] --> Net
  Liability[ローン返済額] --> Net
  Return --> Net[年間収支を計算]
  Net --> Close[年末資産 = 期首資産 + 年間収支]
  Liability --> Debt[年末負債]
  Close --> Worth[純資産 = 年末資産 - 年末負債]
  Close --> Next[翌年の期首資産]
```

金融資産と負債は分けて扱います。試算の基準年（初年度）は既定でランタイムの現在年（`new Date().getFullYear()`）を使い、`simulatePlan` / `summarizeLiabilitiesByYear` / `summarizeRecurringItemsByYear` / `normalizePlan` の末尾に付いた任意の `baseYear` 引数で上書きできます（テストは決定性のため明示的に指定します）。年の経過でイベントや期間付き収支・ローン日付が黙って破棄されないよう、正規化のフィルタは現在年に依存しない絶対的な妥当年の範囲（`1900`〜`2200`）で保持し、試算期間外は描画時にのみ除外します。`summarizeRecurringItemsByYear` は期間付き収支を年次の追加収入・追加支出へ集計します。`createMonthlyRepaymentSchedule` は住宅ローンの月次返済額、元金、利息、残高を生成し、年次試算は返済額を年間収支から差し引き、年末負債と純資産を表示します。固定金利は全期間へ同じ金利を適用し、金利スケジュールがある場合は指定年月以降の残期間で返済額を再計算します。

各年次行には基準年からの経過に応じた年齢 `age = currentAge + index` を持たせ、給与収入は年齢が `retirementAge` に到達した年から停止します（`retirementAge <= currentAge` の場合は全期間で給与なし）。年金収入は年齢が `pensionStartAge` に達した年から `pensionAnnualAmount` を名目固定で加算し、収入成長率も物価上昇率も適用しません（説明容易性を優先した簡略化です。就労外の変動収入は期間付き収支でモデル化します）。年齢・退職・年金の各値を持たない既存の保存データは、読込時の `normalizePlan` で既定値（現在年齢 `40`、退職年齢 `65`、年金開始年齢 `65`、年金額 `180` 万円）が補われるため、試算結果は退職・年金を織り込んだ従来より現実的な値へ変わります。年齢は `0`〜`100`、年金開始年齢は繰上げ・繰下げの受給範囲に合わせ `60`〜`75` に丸めます。

`createStressVariants(rawPlan, baseYear)` は、運用0%・インフレ+1%・収入-10%・金利+1%（住宅ローンなど元金が正の負債がある場合のみ）という主要な前提を1項目ずつ悪化させた決定的なバリアントを返す純粋関数です。モンテカルロのような確率的シナリオではなく、単一要因を動かした説明可能な比較にとどめています。各バリアントは `normalizePlan` を通した完全なプランを持ち、入力プランを変更しません。画面は基本プランと各バリアントを `simulatePlan` へ渡した最終純資産・最低資産・資産不足年を並べた表で表示し、名目/実質の表示切替にも追従します。

## セキュリティ基準線

Phase 0では匿名MVPとして扱える範囲に絞り、実名、住所、口座番号、健康情報、外部AI送信は扱いません。

- 画面描画は `src/app.js` のDOM API、`textContent`、SVG DOMで行います。利用者入力をHTML文字列として挿入しません。
- `npm run check` は `innerHTML` と `insertAdjacentHTML` の再混入、保存ガード、正規化制限、開発サーバーの基本HTTPセキュリティヘッダーを検査します。
- `scripts/serve.js` はCSP、`X-Content-Type-Options`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy` を返します。
- `src/storage.js` がIndexedDB優先のブラウザ保存、localStorageフォールバック、旧localStorage移行、JSON退避/復元を担当します。匿名データの保存だけに使い、保存データには `schemaVersion`、`appVersion`、作成・更新日時、通貨単位、世帯、シナリオ配列を持たせます。破損JSONや上限超過は初期値へ戻し、未知バージョンは保存内容を壊さず初期表示にします。
- 画面には端末内保存の限界、共有端末で使わないこと、端末内データの削除方法を表示します。

## Phase 1のローカル保存

画面では現在の基本プランをIndexedDBへ自動保存し、使えない環境では `lifeplan-local-v1` へフォールバックします。シナリオ名、最終更新日時、シナリオ一覧、複製、削除、平文JSON退避/復元、全削除を扱えます。全削除はIndexedDBの現行データと新旧localStorageキーを削除し、初期状態へ戻します。

容量不足や保存失敗は `#save-state` に表示し、JSON退避で復旧できる導線を残します。現在は匿名MVPの範囲に限定してブラウザ内保存を使い、実名、住所、口座番号、健康情報などの機密情報は保存対象外です。暗号化バックアップはPhase 3の保存強化として扱います。

## Phase 2の負債モデル

画面では住宅ローンを1本入力できます。借入額、借入年月、返済期間、返済方式、当初金利、金利変更月、変更後金利、繰上返済（年月・金額・型・手数料）をScenarioの `plan.liabilities` に保存します。借入額が0の場合は負債なしとして扱います。

月次返済予定表は `createMonthlyRepaymentSchedule` の結果をそのまま表示します。年次キャッシュフローではローン返済、年末負債、純資産を別列にし、金融資産だけの推移と負債控除後の見方を分離します。

繰上返済は `Liability.prepayments` に複数件を保持できるモデルで、`normalizePrepayments` が金額0以下の破棄・月次順の整列・件数上限（`prepaymentMaxCount`）・手数料上限（`prepaymentFeeMax`）を担います（画面からは1件だけ入力します）。指定月では通常返済後の残高から繰上元本を差し引き、**期間短縮型**は月々の返済額を据え置いて完済を早め、**返済額軽減型**は残りの当初期間を保ったまま次月以降の返済額を引き下げます（元利均等は返済額を金利変更と返済額軽減型のときだけ再計算し、金利一定区間では毎月再計算と同一の結果になります）。手数料は元本・利息とは分離した別コストで、`summarizeLiabilitiesByYear` では年間返済額（`liabilityPayment`）にのみ加算し、`liabilityInterest` / `liabilityPrincipal` には混ぜません（`liabilityPrepaymentFee` として別集計）。繰上返済のないプランは従来と同一の数値を維持する純粋な追加機能です（`schemaVersion` は1のまま）。

## Phase 2の期間付き収支

画面では期間付き収入・支出を複数行入力できます。各行は種別、名称、開始年、終了年、年額、成長率を持ち、Scenarioの `plan.recurringItems` に保存します。既存の `annualIncome` / `annualExpenses` はベース収支として引き続き保存し、期間付き収支は対象年だけ追加されます。

年次キャッシュフローの収入列と生活支出列は、ベース収支と期間付き収支を合算した値です。比較シナリオ、JSON退避/復元、暗号化退避/復元、全削除、シナリオ複製でも同じ保存契約を使います。

教育費プリセットは、子どもの誕生年と進路（公立/私立、大学は国公立・私立文系・私立理系）から段階別の期間付き支出を生成します。制度値・統計値は `src/education-presets.js` に出典・URL・取得日付きで計算エンジンと分離して保持します。金額は文科省「令和5年度子供の学習費調査」等に基づく今日の価格の概算（名目値・成長率0既定）で、学齢（4月始まり）は暦年へ近似します。基準年より前に終了した段階は生成せず、途中の段階は開始年を基準年へ丸めます。生成後は通常の期間付き収支の行として編集・削除でき、保存契約は変更しません。

手取り換算ヘルパーは、額面年収（万円）から概算の手取り年収を求め「年間の世帯収入」へ反映します。年収帯ごとの概算手取り率（300万82%〜3000万62%）は `src/net-income.js` に出典・取得日付きで計算エンジンと分離して保持し、境界での不連続を避けるためアンカー点間を線形補間して手取り率を求めます。あくまで会社員を想定した生活設計用の概算であり、扶養・控除・自治体の税率で実際の手取りは変わります。額面年収の入力欄自体は保存対象外（保存スキーマ・schemaVersionともに変更なし）で、換算結果を反映した後の年間収入だけが通常どおり保存されます。

## Phase 3の出力とバックアップ

印刷ボタンはブラウザの印刷機能を呼び、`@media print` で入力フォームを除いたサマリー、年次キャッシュフロー、月次返済予定、免責を印刷対象にします。CSV出力は年次キャッシュフローを対象にし、`=`, `+`, `-`, `@`, タブ、復帰で始まるセルへプレフィックスを付けて表計算ソフトの数式注入を避けます。

平文JSON退避は互換用に残しますが、画面で平文であることを明示します。暗号化JSON退避はWeb Crypto APIのAES-GCMとPBKDF2-SHA256を使い、パスフレーズは保存しません。復元時は形式、認証タグ、保存契約を検証し、誤パスフレーズや改ざんデータは初期データへ戻して保存しません。

## Phase 4のサーバー判断

現時点の主要機能はローカル保存、JSONバックアップ、印刷、CSV出力で満たせるため、API、DB、認証、Dockerは導入しません。サーバーが必要になるのは複数端末同期、FP業務での共同編集、アカウント共有を実装する場合だけです。その場合も、計算エンジンは `src/domain.js` に残し、APIや認証の都合を混ぜない構成を維持します。

## Phase 5の外部送信境界

外部連携とAI支援は現時点では実装しません。主要機能は外部送信なしで動き、APIキーをブラウザへ置きません。`npm run check` は `fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`sendBeacon`、APIキー文字列の混入を検出します。将来追加する場合は、既定OFF、送信項目プレビュー、明示同意、サーバー経由のキー管理を先に設計します。

`src/**` と `index.html` は外部送信APIを一切持ちませんが、PWAのService Worker（`sw.js`）だけは同一オリジンのキャッシュ管理に限って `fetch` を使うため、外部送信境界の**明示的な例外**として扱います。境界は専用の静的検査で強制します。`sw.js` 内のネットワークアクセスは唯一の正準形 `fetch(event.request)` だけに限定し（`npm run check` は `fetch(` の出現数が全て `fetch(event.request` の一部であることを数え上げで検証）、絶対URL（`http://` / `https://`）と `XMLHttpRequest` などの他の送信APIを禁止します。取得先は相対パス・同一オリジンだけです。加えて `manifest.webmanifest` を必須項目（`start_url` / `display` / 相対srcのアイコン）付きで検証し、`index.html` の `rel="manifest"` と `src/app.js` のService Worker登録の存在も確認します。キャッシュ戦略はネットワーク優先＋キャッシュフォールバックで、オンライン時は常に最新を取得し、オフライン時のみキャッシュから応答します。配信アセットを更新したときは `CACHE_NAME`（現在 `lifeplan-cache-v1`）を必ず更新し、`activate` 時に旧キャッシュを削除します。`sw.js` のプリキャッシュ一覧が `src/app.js` のimportグラフと一致することは `test/pwa.test.js` で担保し、新モジュールの登録忘れを回帰検出します。

## PWA（オフライン利用・ホーム画面インストール）

依存ライブラリなし・ローカルファーストの構成をそのまま活かし、PWAとして提供します。ルート直下に `manifest.webmanifest`（`display: standalone`、`start_url` / `scope` は `./`、テーマ色はアプリのアクセント緑 `#187a5b`、背景色はページ背景 `#f5f4ef`）、アプリアイコン `icon.svg`、Service Worker `sw.js` を置きます（`src/` ではなくルート直下に置くのは、Service Workerのスコープをアプリ全体に及ぼすためです）。初回訪問でアセットをプリキャッシュし、以降はオフラインでも起動できます。外部送信は行わず、送信境界は上記の専用検査で強制します。`apple-touch-icon` はSVGを指定していますが、iOSはSVGのタッチアイコンを十分に扱えないため、あくまでベストエフォートです。
