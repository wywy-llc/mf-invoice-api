# テストの書き方

`test/` 配下のテストに適用する。repo 全体の規約は `../CLAUDE.md`、ファクトリーの作り方は `factories/CLAUDE.md` が SoT である。書き方の見本は `service/office-service.test.ts`。

## 構造

- `describe` で対象のサービス・関数をまとめ、`it` に 1 ケースを書く。正常系と異常系は分けて書く
- エッジケースは指示された時だけ足す。必要の明確でないケースは保守の手間だけを増やすため

## データ

- テストデータは `factories/` のファクトリーで作り、オブジェクトリテラルで手書きしない。型の変更を 1 か所で吸収するため
- 対象の型にファクトリーが無ければ、先に `factories/CLAUDE.md` に沿って足す
- ファクトリーの連番は `setup.ts` が各テストの前にリセットするので、テストファイルでは呼ばない

## モック

- `UrlFetchApp` は `helpers/gas-mock.ts` の helper(`stubUrlFetchJson`・`stubUrlFetch`・`stubUrlFetchEmpty`・`stubUrlFetchError`・`makeHttpResponse`)でモックする。足りない形は同じファイルに helper を足す
- helper の無い GAS グローバル(`PropertiesService` など)は `vi.stubGlobal()` で直接モックする
- モックの呼出し履歴と `vi.stubGlobal()` は、Vitest 5 の既定の `clearMocks` と `vitest.config.mts` の `unstubGlobals` により各テストの前に戻る。テストファイルで `vi.clearAllMocks()`・`vi.unstubAllGlobals()` を呼ばない
- `vi.stubGlobal()` は `it` の中か `beforeEach` で呼ぶ。`beforeAll` や describe の直下で張った stub は、最初のテストの前に外れるため
- 実 MF API は叩かない

## 検証

- `it` 名には「何を」「どうすると」「どうなる」を日本語で書く(例: `page/perPageを指定すると、クエリに反映したリクエストを送信する`)
- `expect` は具体値で比べ、エラーはメッセージまで比べる(例: `toThrow('billingId is required.')`)

## コメント

- データとモックの塊の冒頭に、役割と意図を書く。1 つの `it` で複数を検証する時は番号を付ける
- コードから読める「何」ではなく「なぜ」を書く

## 書かないテスト

- ログ出力(`console.log` など)の有無
- Vitest・GAS など外部ライブラリ自体の挙動
