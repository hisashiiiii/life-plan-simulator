# アーキテクチャ

## 方針

MVPでは静的配信可能なクライアント完結構成を採用しました。計算ロジックをUIから分離し、バックエンドを追加するときにも計算ルールを移植しやすくしています。

```mermaid
flowchart LR
  User[利用者] --> UI[index.html / app.js]
  UI --> Domain[domain.js\n正規化・年次試算]
  Domain --> UI
  UI <--> Storage[(Local Storage)]
  UI --> View[サマリー・SVGグラフ・収支表]
  Tests[node:test] --> Domain
  CI[GitHub Actions] --> Tests
  CI --> Check[静的構成チェック]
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
  UI->>Domain: normalizePlan(plan)
  Domain-->>UI: 正規化済みプラン
  UI->>Domain: simulatePlan(plan)
  Domain-->>UI: 年次行と集計指標
  UI->>DOM: サマリー・グラフ・表を描画
  User->>UI: 前提またはイベントを変更
  UI->>Store: プランを自動保存
  UI->>Domain: 再試算
  UI->>DOM: 結果を即時更新
```

## データモデル

金額はすべて万円、率はパーセントで保持します。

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
