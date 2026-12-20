# @wywyjp/mf-invoice-api-types

マネーフォワード クラウド請求書API v3 の GAS ライブラリ [mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api) の型宣言です。
clasp と TypeScript で書く利用者が、名前空間 `MfInvoiceApi` の型補完と型チェックに使います。
実行時のコードは含みません。ライブラリ本体は GAS ライブラリとして追加してください。

## 使い方

```bash
npm i -D @wywyjp/mf-invoice-api-types
```

`tsconfig.json` の `compilerOptions.types` に足します。

```json
{
  "compilerOptions": {
    "types": ["google-apps-script", "@wywyjp/mf-invoice-api-types"]
  }
}
```

## AI エージェント向けの資料

AI コーディングエージェントが `node_modules/@wywyjp/mf-invoice-api-types/` から読めるように、次の資料を同梱しています。

- `AGENTS.md`: 名前空間・認証の定型コード・6サービスの早見表・動作サンプル
- `llms.txt` / `llms-full.txt`: 索引と全文ドキュメント

URL で渡す場合は https://wywy-llc.github.io/mf-invoice-api/llms.txt と https://wywy-llc.github.io/mf-invoice-api/llms-full.txt を使います。

## 版

パッケージの版はリポジトリの tag (semver) と同じです。
`appsscript.json` に書く GAS 版番号との対応は、README の[バージョン対応表](https://github.com/wywy-llc/mf-invoice-api#バージョン対応表)を見てください。
同じ内容の `mf-invoice-api.d.ts` を、各版の [GitHub Release](https://github.com/wywy-llc/mf-invoice-api/releases) にも添付しています。

## ライセンス

Apache-2.0
