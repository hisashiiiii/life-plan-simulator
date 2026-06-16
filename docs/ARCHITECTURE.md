# アーキテクチャ

## 方針

MVPでは静的配信可能なクライアント完結構成を採用しました。計算ロジックをUIから分離し、バックエンドを追加するときにも計算ルールを移植しやすくしています。

```mermaid
flowchart LR
  User[利用者] --> UI[index.html / app.js]
  UI --> Domain[domain.js\n正規化・年次試算]
  UI --> StorageModule[storage.js\n保存サイズ・破損ガード]
  Domain --> UI
  StorageModule <--> Storage[(Local Storage\n匿名MVP用・サイズ上限あり)]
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

  UI->>Store: 保存済みプランを取得
  UI->>UI: サイズ上限・JSON破損を確認
  UI->>Domain: normalizePlan(plan)
  Domain-->>UI: 正規化済みプラン
  UI->>Domain: simulatePlan(plan)
  Domain-->>UI: 年次行と集計指標
  UI->>DOM: DOM APIとtextContentで描画
  User->>UI: 前提またはイベントを変更
  UI->>Store: サイズ上限内ならプランを自動保存
  UI->>Domain: 再試算
  UI->>DOM: 結果を即時更新
  User->>UI: 端末内データを全削除
  UI->>Store: localStorageから削除
```

## データモデル

金額はすべて万円、率はパーセントで保持します。
UI、保存復元、試算はいずれも `normalizePlan` を通し、`PLAN_LIMITS` の境界内に丸めます。現在の上限は、金額 `0` から `100000` 万円、イベント金額 `-100000` から `100000` 万円、試算期間 `5` から `50` 年、率 `-20` から `20` パーセント、イベント最大 `30` 件です。非数値、`NaN`、`Infinity` は画面や試算行に出さず、既定値または境界値に正規化します。

```mermaid
erDiagram
  PLAN ||--o{ LIFE_EVENT : contains
  PLAN ||--|{ CASHFLOW_ROW : generates

  PLAN {
    number initialAssets
    number annualIncome
    number annualExpenses
    number years
    number incomeGrowthRate
    number inflationRate
    number investmentReturnRate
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
    number investmentGain
    number netCashflow
    number closingAssets
  }
```

## 年次計算

```mermaid
flowchart TD
  Start[期首資産] --> Return[運用益 = 期首資産 x 利回り]
  Income[収入 = 初年度収入 x 収入成長率] --> Net
  Expense[生活支出 = 初年度支出 x 物価上昇率] --> Net
  Event[当年イベント金額] --> Net
  Return --> Net[年間収支を計算]
  Net --> Close[年末資産 = 期首資産 + 年間収支]
  Close --> Next[翌年の期首資産]
```

負の資産にも同じ運用利回りが適用されるため、実質的には借入コスト相当として働きます。将来は負債を別エンティティとして扱う予定です。

## セキュリティ基準線

Phase 0では匿名MVPとして扱える範囲に絞り、実名、住所、口座番号、健康情報、外部AI送信は扱いません。

- 画面描画は `src/app.js` のDOM API、`textContent`、SVG DOMで行います。利用者入力をHTML文字列として挿入しません。
- `npm run check` は `innerHTML` と `insertAdjacentHTML` の再混入、保存ガード、正規化制限、開発サーバーの基本HTTPセキュリティヘッダーを検査します。
- `scripts/serve.js` はCSP、`X-Content-Type-Options`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy` を返します。
- `src/storage.js` が `localStorage` の読み書きを担当します。匿名データの一時保存だけに使い、保存データにはサイズ上限を設け、破損JSONや上限超過は削除して初期値へ戻します。
- 画面には端末内保存の限界、共有端末で使わないこと、端末内データの削除方法を表示します。
