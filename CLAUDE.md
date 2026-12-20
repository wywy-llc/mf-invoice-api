# CLAUDE.md

マネーフォワード クラウド請求書API v3 の TypeScript クライアント。**Google Apps Script (GAS) ライブラリ**として配布し、利用者は自分の GAS プロジェクト(スプレッドシート紐付け)にスクリプト ID で追加する。スタンドアロンアプリ・サーバーではない。利用者向けドキュメントは `docs/reference.md`。

## 文書の分担

|file|SoT の範囲|
|-|-|
|`CLAUDE.md`(本書)|repo 全体: コマンド・構成・開発規約|
|`test/CLAUDE.md`|テストの書き方: 構造・データ・モック・検証|
|`test/factories/CLAUDE.md`|ファクトリーの作り方: 命名・パターン・登録|

同じ規則は 1 か所にだけ書き、他の文書からは参照する。食い違えば範囲の狭い文書を優先する。

## コマンド

- `npm run lint` — ライセンスヘッダー付与 → `eslint --fix`。ファイルを書き換える
- `npm run lint:fix` — `eslint --fix` のみ
- `npm run lint:ci` — `eslint` のみで書き換えない。CI が使う
- `npm run format` — `prettier --write src/ test/`
- `npm run typecheck` — `tsc --noEmit` に加え、build 用の `tsconfig.build.json` (src だけ、テストの型なし) でも検査する
- `npm test` — `vitest run`(coverage 常時有効)。1 ファイルだけ: `npx vitest run test/lib/date-util.test.ts`
- `npm run test:mutation` — Stryker (vitest-runner、typescript-checker なし) で mutation testing を行い、score を表示して `reports/mutation/mutation.html` に出す。設定は `stryker.config.json`。CI と pre-commit では走らない
- `npm run types:generate` — `src/@types/*.d.ts` から配布用の統合型宣言を生成し、`examples/agent-context/mf-invoice-api.d.ts` と `packages/mf-invoice-api-types/index.d.ts` (gitignore 済み) に書き、型パッケージの `package.json` の `version` に root の `version` を写し、`llms.txt`・`llms-full.txt`・`examples/agent-context/AGENTS.md` を型パッケージへ写す。内部用の宣言の除外一覧は `scripts/generate-types.ts` にだけ置く。`src/@types/` を変えたら実行して commit する
- `npm run types:check` — 生成結果と commit 済みの examples の差、型パッケージと root の版の差を検出する。CI が使う
- `npm run types:check-pack` — 型パッケージの `npm pack --dry-run` の中身が `.d.ts`・`package.json`・`README.md`・`LICENSE`・`AGENTS.md`・`llms.txt`・`llms-full.txt` だけかを確かめる。先に `types:generate` が要る
- `npm run build` — Rollup で `dist/` に出力する。target は es2020 に留める (理由は `tsconfig.json` のコメント)。`package.json` の `main` は `build/index.js` を指すが、実際の出力先は `dist/` である(既知の不整合。黙って直さない)
- `npm run deploy` — lint・test・build の後、**dev** の GAS プロジェクトへ `clasp push -f`。確認なしで実行してよい
- `npm run deploy:prod` — 同じ手順で**本番**の GAS プロジェクトへ `clasp push`。本番への反映は戻せないため、実行前にユーザーに確認する
- deploy 系には gitignore 済みの `.clasp-dev.json` / `.clasp-prod.json` とローカルの `clasp login` が要る
- pre-commit(`.husky/pre-commit`): `lint-staged`(eslint --fix・prettier、`src/**/*.ts` は `vitest related --run`)→ `tsc --noEmit`
- CI(`.github/workflows/ci.yml`): push・PR で `typecheck` → `lint:ci` → `test` → `types:check` → `types:check-pack`
- release(`.github/workflows/release.yml`): `v*` の tag の push で型宣言を生成し、`@wywyjp/mf-invoice-api-types` を npm に公開して、同じ `.d.ts` を Release に添付する。tag から `v` を外した値が root の `version` と違えば公開の前に止まる。型パッケージの版は手で書かない

## 構成

- `src/index.ts` — GAS から呼ばれる公開 API(`createClient`・`mfCallback` など)
- `src/lib/` — API クライアント(`mf-client.ts`)・OAuth2 フロー(`mf-oauth2.ts`)・ユーティリティ
- `src/service/` — MF API のリソースごとのサービス。すべて `service-base.ts` を継承する。リソースの追加は skill `add-mf-service` に従う
- `src/@types/` — `lib/`・`service/` の各モジュールと 1:1 に対応する `.d.ts`
- 外部 GAS ライブラリ `OAuth2`(apps-script-oauth2)に依存する。`appsscript.json` で宣言し、npm の依存には現れない
- `scripts/` — 配布用の型宣言の生成と検査(Node で直接実行する TypeScript)
- `packages/mf-invoice-api-types/` — 型だけの npm パッケージ `@wywyjp/mf-invoice-api-types`。`index.d.ts` と同梱の資料 (`AGENTS.md`・`llms.txt`・`llms-full.txt`) は生成時の写し
- `test/` — `src/` と同じ並びの単体テスト(`lib/`・`service/`・`scripts/`)、GAS モックの helper(`helpers/`)、ファクトリー(`factories/`)

## 開発規約

- `src/` を変えたら対応する単体テストを足すか直す。書き方は `test/CLAUDE.md` に従う。実 MF API との結合はスプレッドシート経由で手動確認する
- コミットメッセージは `{Prefix}: [{scope}] 日本語の説明`(例: `Add: [factories] テストファクトリー基盤を追加`)。Prefix は `Add`/`Fix`/`Mod`/`Refactor`/`Del`/`Verup`/`Doc` で、Conventional Commits ではない
- フォーマットは `.prettierrc.json` と `eslint.config.mjs` が定め、pre-commit が自動で直す
- Node.js は `>=24`(`.nvmrc`)
- ライセンスヘッダーは `npm run lint` が `src/` に付ける。対象は `license-config.json` が決める
