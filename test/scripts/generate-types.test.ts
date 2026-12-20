import { tmpdir } from 'node:os';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  EXCLUDED_DECLARATIONS,
  SECTIONS,
  ROOT,
  buildDistTypes,
  findDrift,
  generateDistTypes,
  readTypeSources,
  syncPackageVersion,
  type TypeSource,
} from '../../scripts/generate-types';
import {
  EXPECTED_PACK_FILES,
  findPackProblems,
  parsePackFiles,
} from '../../scripts/check-types-pack';

// SECTIONS の全ファイルを空の namespace で用意し、テストごとに必要なファイルだけ中身を差し替える。
// 対象は .d.ts の文字列であり API のモデルではないため、ファクトリーではなく文字列で組み立てる
function makeSources(overrides: Record<string, string>): TypeSource[] {
  const exclusionSource = Object.entries(EXCLUDED_DECLARATIONS)
    .map(
      ([ns, names]) =>
        `declare namespace ${ns} {\n${names.map(n => `  interface ${n} {}`).join('\n')}\n}\n`
    )
    .join('');
  const base: Record<string, string> = {
    'internal.d.ts': exclusionSource,
    ...Object.fromEntries(
      SECTIONS.map(s => [s.file, 'declare namespace MfInvoiceApi {}\n'])
    ),
  };
  return Object.entries({ ...base, ...overrides }).map(([name, text]) => ({
    name,
    text,
  }));
}

function compileDiagnostics(dts: string): string[] {
  // 生成物を単独のファイルとして、利用者と同じく google-apps-script の型だけを足して型検査する
  const dir = mkdtempSync(path.join(tmpdir(), 'mf-types-'));
  const fileName = path.join(dir, 'mf-invoice-api.d.ts');
  writeFileSync(fileName, dts);
  const program = ts.createProgram([fileName], {
    noEmit: true,
    strict: true,
    lib: ['lib.es2020.d.ts'],
    types: [],
    typeRoots: [path.join(ROOT, 'node_modules/@types')],
  });
  return ts
    .getPreEmitDiagnostics(program)
    .map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

describe('generateDistTypes', () => {
  describe('正常系', () => {
    it('除外一覧の宣言を JSDoc ごと落とし、それ以外の宣言を残す', () => {
      const result = generateDistTypes(
        makeSources({
          'service-base.d.ts': `declare namespace MfInvoiceApi {
  /** 入金ステータス */
  export const PaymentStatus: { readonly default: '0' };
  /** HTTPメソッド */
  export const ReqMethod: { readonly GET: 'get' };
  export type ReqMethod = (typeof ReqMethod)[keyof typeof ReqMethod];
}
`,
        })
      );

      expect(result).toContain(`  /** 入金ステータス */
  export const PaymentStatus: { readonly default: '0' };`);
      expect(result).not.toContain('ReqMethod');
      expect(result).not.toContain('HTTPメソッド');
    });

    it('すべての宣言を除外した namespace は出力しない', () => {
      const result = generateDistTypes(makeSources({}));

      expect(result).not.toContain('declare namespace OAuth2');
    });

    it('SECTIONS の順に節の見出しを付けて宣言を並べる', () => {
      const result = generateDistTypes(
        makeSources({
          'mf-invoice-api.d.ts':
            'declare namespace MfInvoiceApi {\n  interface Billing {}\n}\n',
          'index.d.ts':
            'declare namespace MfInvoiceApi {\n  function getRedirectUri(): string;\n}\n',
        })
      );

      // 1. 先頭はヘッダーで、google-apps-script の型を参照する
      expect(result.startsWith('/**\n * MfInvoiceApi')).toBe(true);
      expect(result).toContain('/// <reference types="google-apps-script" />');
      // 2. 節は SECTIONS の順(index → モデル)で、宣言の無い節は見出しも出さない
      expect(result).toContain(`declare namespace MfInvoiceApi {
  //== トップレベル関数(利用者側のコードから \`MfInvoiceApi.xxx\` で呼び出す) ==//

  function getRedirectUri(): string;

  //== モデル / DTO ==//

  interface Billing {}
}
`);
    });
  });

  describe('異常系', () => {
    it('SECTIONS に無いファイルに公開する宣言があると、節の追加を求めて例外を投げる', () => {
      const sources = makeSources({
        'new-service.d.ts':
          'declare namespace MfInvoiceApi {\n  interface NewService {}\n}\n',
      });

      expect(() => generateDistTypes(sources)).toThrow(
        'src/@types/new-service.d.ts の公開宣言(NewService)を置く節が SECTIONS に無い'
      );
    });

    it('除外一覧の宣言が src/@types に無いと、一覧の見直しを求めて例外を投げる', () => {
      const sources = makeSources({}).filter(s => s.name !== 'internal.d.ts');

      expect(() => generateDistTypes(sources)).toThrow(
        'EXCLUDED_DECLARATIONS の宣言が src/@types に無い: OAuth2.createService, OAuth2.OAuth2Service, MfInvoiceApi.MfOAuth2, MfInvoiceApi.TextLinkUtil, MfInvoiceApi.ReqMethod'
      );
    });

    it('SECTIONS のファイルが src/@types に無いと例外を投げる', () => {
      const sources = makeSources({}).filter(s => s.name !== 'date-util.d.ts');

      expect(() => generateDistTypes(sources)).toThrow(
        'SECTIONS の src/@types/date-util.d.ts が無い'
      );
    });

    it('1 文で複数の変数を宣言すると、除外を名前ごとに決められないため例外を投げる', () => {
      const sources = makeSources({
        'service-base.d.ts':
          'declare namespace MfInvoiceApi {\n  export const Foo: {}, ReqMethod: {};\n}\n',
      });

      expect(() => generateDistTypes(sources)).toThrow(
        'service-base.d.ts: 1 文で複数の変数を宣言している。1 文 1 宣言に分ける: export const Foo: {}, ReqMethod: {};'
      );
    });

    it('namespace 以外の top-level 宣言があると例外を投げる', () => {
      const sources = makeSources({
        'index.d.ts': 'declare function stray(): void;\n',
      });

      expect(() => generateDistTypes(sources)).toThrow(
        'index.d.ts: namespace 以外の top-level 宣言は扱えない'
      );
    });
  });
});

describe('buildDistTypes', () => {
  it('実際の src/@types から生成すると、単独で型検査を通り、公開関数を含み内部用の宣言を含まない', async () => {
    const result = await buildDistTypes(readTypeSources());

    // 1. TS1038(ambient 内の declare)などの診断が出ない
    expect(compileDiagnostics(result)).toEqual([]);
    // 2. 公開関数 setRequestLogEnabled を含む
    expect(result).toContain(
      'function setRequestLogEnabled(enabled: boolean): void;'
    );
    // 3. 内部用の宣言を含まない
    for (const name of [
      'OAuth2Service',
      'MfOAuth2',
      'TextLinkUtil',
      'ReqMethod',
    ]) {
      expect(result).not.toContain(name);
    }
  });
});

describe('findDrift', () => {
  const ok = {
    generated: 'same',
    committed: 'same',
    rootVersion: '1.2.0',
    packageVersion: '1.2.0',
  };

  it('生成結果と commit 済みの内容・版が一致すると、空配列を返す', () => {
    expect(findDrift(ok)).toEqual([]);
  });

  it('commit 済みの内容が生成結果と違うと、再生成を求める文を返す', () => {
    expect(findDrift({ ...ok, committed: 'old' })).toEqual([
      'examples/agent-context/mf-invoice-api.d.ts が src/@types からの生成結果と違う。npm run types:generate を実行して commit する',
    ]);
  });

  it('型パッケージの版が root と違うと、版のずれを示す文を返す', () => {
    expect(findDrift({ ...ok, packageVersion: '1.1.0' })).toEqual([
      'packages/mf-invoice-api-types/package.json の version (1.1.0) が root の version (1.2.0) と違う。npm run types:generate を実行して commit する',
    ]);
  });
});

describe('syncPackageVersion', () => {
  it('root の version を写し、ほかの項目と並びを保つ', () => {
    const before = JSON.stringify({
      name: '@wywyjp/mf-invoice-api-types',
      version: '1.1.0',
      types: 'index.d.ts',
    });

    expect(syncPackageVersion(before, '1.3.0')).toBe(`{
  "name": "@wywyjp/mf-invoice-api-types",
  "version": "1.3.0",
  "types": "index.d.ts"
}
`);
  });
});

describe('findPackProblems', () => {
  it('想定のファイルだけなら、空配列を返す', () => {
    expect(findPackProblems([...EXPECTED_PACK_FILES])).toEqual([]);
  });

  it('index.d.ts が無く想定外のファイルがあると、両方を示す文を返す', () => {
    expect(
      findPackProblems([
        ...EXPECTED_PACK_FILES.filter(f => f !== 'index.d.ts'),
        '.gitignore',
      ])
    ).toEqual([
      'パッケージに index.d.ts が無い',
      'パッケージに想定外の .gitignore が入る',
    ]);
  });
});

describe('parsePackFiles', () => {
  it('npm pack --dry-run --json の出力から、ファイルの path を並べ替えて返す', () => {
    const json = JSON.stringify([
      { files: [{ path: 'package.json' }, { path: 'index.d.ts' }] },
    ]);

    expect(parsePackFiles(json)).toEqual(['index.d.ts', 'package.json']);
  });
});
