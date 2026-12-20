# ファクトリーの作り方

`test/factories/` 配下に適用する。ファクトリーを使う側の規則は `../CLAUDE.md` が SoT で、本書は作る側の規則だけを持つ。

## 命名

- ファイルは `{domain}.factory.ts`、export は `{domain}Factory`(例: `billing.factory.ts` の `billingFactory`)
- 一覧レスポンス(一覧 + pagination)は同じファイルに `{domain}sResponseFactory` として置く
- 共通基盤(`createFactoryWrapper`・`resetAllFactories`)は `base.factory.ts` に置く

## パターン

- 既定は Factory.ts(`Factory.Sync.makeFactory`)で、現状の型はすべてこれで書いている
- ネスト 2 段以上か状態 3 種以上の型を足す時だけ Builder(class + メソッドチェーン + `build()` での deep copy)を使い、本節の「現状」を直す。単純な型に Builder は過剰で、複雑な型を Factory.ts で書くとチェーンできず読みにくいため

## 値

- id・code・name など一意な値は `Factory.each(i => ...)` で連番にする。定数的な値(unit・prefecture など)はリテラルのまま書く
- 子エンティティは他のファクトリーの `.build()` / `.buildList()` で組み立てる

```typescript
export const billingFactory = createFactoryWrapper(
  Factory.Sync.makeFactory<MfInvoiceApi.Billing>({
    id: Factory.each(i => `billing_${i + 1}`),
    items: Factory.each(() => billingItemFactory.buildList(1)),
    // ...
  })
);
```

## 登録

- 各ファクトリーは `createFactoryWrapper()` で包んで export する
- 新しいファクトリーは `index.ts` の export と、`resetAllFactorySequences()` 内の `resetAllFactories(...)` の引数の両方に足す。後者を漏らすと連番が前のテストから続き、結果が実行順に依存するため
- `resetAllFactorySequences()` は `test/setup.ts` の `beforeEach` が呼ぶ

## JSDoc

- export ごとに JSDoc と `@example` を 1 つ以上付ける。部分的に上書きする例も、できる範囲で添える
