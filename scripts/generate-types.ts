/**
 * Copyright 2026 wywy LLC and contributors
 */
/// <reference types="node" />
/**
 * src/@types/*.d.ts から配布用の統合型宣言を生成する。
 *
 * - `node scripts/generate-types.ts`: examples/agent-context と packages/mf-invoice-api-types へ書き、
 *   AI エージェント向けの資料 (AGENT_DOCS) を型パッケージへ写し、
 *   型パッケージの package.json の version に root の version を写す(型パッケージの版は手で書かない)
 * - `node scripts/generate-types.ts --check`: commit 済みの配布物と生成結果の差、および型パッケージと root の版の差を検出し、差があれば exit 1
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';
import ts from 'typescript';

export interface TypeSource {
  /** src/@types 内のファイル名(例: index.d.ts) */
  name: string;
  text: string;
}

/**
 * 配布物に含めない内部用の宣言(namespace ごとの名前)。除外の一覧はここにだけ置く。
 * 利用者は OAuth2 ライブラリを直接触らず、MfOAuth2・TextLinkUtil・ReqMethod はライブラリ内部でだけ使う。
 */
export const EXCLUDED_DECLARATIONS: Readonly<
  Record<string, readonly string[]>
> = {
  OAuth2: ['createService', 'OAuth2Service'],
  MfInvoiceApi: ['MfOAuth2', 'TextLinkUtil', 'ReqMethod'],
};

/** 配布物での並び順と節の見出し。ここに無いファイルに公開する宣言があれば生成を止める */
export const SECTIONS: readonly { file: string; title: string }[] = [
  {
    file: 'index.d.ts',
    title:
      'トップレベル関数(利用者側のコードから `MfInvoiceApi.xxx` で呼び出す)',
  },
  {
    file: 'mf-client.d.ts',
    title: 'クライアント(createClient の戻り値。6サービスを束ねる)',
  },
  { file: 'date-util.d.ts', title: '日付ユーティリティ(getDateUtil の戻り値)' },
  { file: 'service-base.d.ts', title: '列挙 / サービス共通基底' },
  { file: 'billing-service.d.ts', title: 'billings(請求書API)' },
  { file: 'quote-service.d.ts', title: 'quotes(見積書API)' },
  { file: 'partner-service.d.ts', title: 'partners(取引先API)' },
  { file: 'item-service.d.ts', title: 'items(品目API)' },
  { file: 'office-service.d.ts', title: 'office(事業所API)' },
  { file: 'sent-history-service.d.ts', title: 'sentHistories(送付履歴API)' },
  { file: 'mf-invoice-api.d.ts', title: 'モデル / DTO' },
];

export const HEADER = `/**
 * MfInvoiceApi — GAS ライブラリ公開API 統合型定義(配布用)
 *
 * このファイルは \`src/@types/*.d.ts\` から \`npm run types:generate\` で生成した配布物です。
 * 手で編集せず、\`src/@types/\` を直してから再生成してください。
 * 同じ内容を npm パッケージ @wywyjp/mf-invoice-api-types と GitHub Release の asset で配布します。
 *
 * 想定利用者: clasp でローカル開発する利用者(AGENTS.md のケースB)。
 * 型補完・型チェックに使います。ブラウザのGASエディタ(ケースA)はこのファイルを読み込みません。
 *
 * 取得方法(どちらも同じ内容):
 * - npm i -D @wywyjp/mf-invoice-api-types し、tsconfig.json の compilerOptions.types に
 *   "@wywyjp/mf-invoice-api-types" を足す
 * - https://github.com/wywy-llc/mf-invoice-api/releases の各版から mf-invoice-api.d.ts を取得し、
 *   srcDir の外(例: types/)に置く
 *
 * ライブラリの追加方法(ケースB):
 * - 利用者側の appsscript.json の dependencies.libraries に記述します。
 * - userSymbol: MfInvoiceApi
 * - libraryId: 1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4
 * - version: GASライブラリのバージョン番号(README のバージョン対応表を参照)
 * - developmentMode: false
 *
 * 使い方の詳細: examples/agent-context/AGENTS.md を参照。
 */
/// <reference types="google-apps-script" />
`;

interface Member {
  namespace: string;
  name: string;
  text: string;
}

function declarationName(stmt: ts.Statement): string | undefined {
  if (ts.isVariableStatement(stmt)) {
    const decl = stmt.declarationList.declarations[0];
    return decl && ts.isIdentifier(decl.name) ? decl.name.text : undefined;
  }
  if (
    ts.isFunctionDeclaration(stmt) ||
    ts.isInterfaceDeclaration(stmt) ||
    ts.isClassDeclaration(stmt) ||
    ts.isTypeAliasDeclaration(stmt) ||
    ts.isEnumDeclaration(stmt) ||
    ts.isModuleDeclaration(stmt)
  ) {
    return stmt.name && ts.isIdentifier(stmt.name) ? stmt.name.text : undefined;
  }
  return undefined;
}

/** 1 ファイルの namespace 直下の宣言を、先行する JSDoc・コメントごと取り出す */
function extractMembers(source: TypeSource): Member[] {
  const sf = ts.createSourceFile(
    source.name,
    source.text,
    ts.ScriptTarget.ES2020,
    true
  );
  const members: Member[] = [];
  for (const stmt of sf.statements) {
    if (
      !ts.isModuleDeclaration(stmt) ||
      !stmt.body ||
      !ts.isModuleBlock(stmt.body)
    ) {
      throw new Error(
        `${source.name}: namespace 以外の top-level 宣言は扱えない`
      );
    }
    const namespace = stmt.name.getText(sf);
    for (const member of stmt.body.statements) {
      // 1 文で複数の変数を宣言すると、除外と節の振り分けを名前ごとに決められないため止める
      if (
        ts.isVariableStatement(member) &&
        member.declarationList.declarations.length !== 1
      ) {
        throw new Error(
          `${source.name}: 1 文で複数の変数を宣言している。1 文 1 宣言に分ける: ${member.getText(sf).slice(0, 40)}`
        );
      }
      const name = declarationName(member);
      if (!name) {
        throw new Error(
          `${source.name}: 名前を読めない宣言がある: ${member.getText(sf).slice(0, 40)}`
        );
      }
      const text = source.text
        .slice(member.getFullStart(), member.getEnd())
        .replace(/^\r?\n/, ''); // 直前の行末の改行だけを落とし、宣言間の空行は保つ
      members.push({ namespace, name, text });
    }
  }
  return members;
}

/** 整形前の統合型宣言を組み立てる */
export function generateDistTypes(sources: readonly TypeSource[]): string {
  const sectionFiles = new Set(SECTIONS.map(s => s.file));
  const byName = new Map(sources.map(s => [s.name, s]));
  const usedExclusions = new Set<string>();
  const isExcluded = (m: Member) => {
    const hit = EXCLUDED_DECLARATIONS[m.namespace]?.includes(m.name) ?? false;
    if (hit) usedExclusions.add(`${m.namespace}.${m.name}`);
    return hit;
  };

  for (const source of sources) {
    if (sectionFiles.has(source.name)) continue;
    const publicMembers = extractMembers(source).filter(m => !isExcluded(m));
    if (publicMembers.length > 0) {
      throw new Error(
        `src/@types/${source.name} の公開宣言(${publicMembers.map(m => m.name).join(', ')})を置く節が SECTIONS に無い`
      );
    }
  }

  // namespace ごとに、節の順で宣言を並べる
  const blocks = new Map<string, string[]>();
  for (const section of SECTIONS) {
    const source = byName.get(section.file);
    if (!source) {
      throw new Error(`SECTIONS の src/@types/${section.file} が無い`);
    }
    const grouped = new Map<string, string[]>();
    for (const m of extractMembers(source)) {
      if (isExcluded(m)) continue;
      grouped.set(m.namespace, [...(grouped.get(m.namespace) ?? []), m.text]);
    }
    for (const [namespace, texts] of grouped) {
      const chunks = blocks.get(namespace) ?? [];
      chunks.push(`  //== ${section.title} ==//\n\n${texts.join('\n')}`);
      blocks.set(namespace, chunks);
    }
  }

  const stale = Object.entries(EXCLUDED_DECLARATIONS)
    .flatMap(([ns, names]) => names.map(n => `${ns}.${n}`))
    .filter(key => !usedExclusions.has(key));
  if (stale.length > 0) {
    throw new Error(
      `EXCLUDED_DECLARATIONS の宣言が src/@types に無い: ${stale.join(', ')}`
    );
  }

  const body = [...blocks]
    .map(
      ([ns, chunks]) => `declare namespace ${ns} {\n${chunks.join('\n\n')}\n}\n`
    )
    .join('\n');
  return `${HEADER}${body}`;
}

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
export const TYPES_DIR = path.join(ROOT, 'src/@types');
export const EXAMPLES_OUTPUT = path.join(
  ROOT,
  'examples/agent-context/mf-invoice-api.d.ts'
);
export const PACKAGE_DIR = path.join(ROOT, 'packages/mf-invoice-api-types');

/**
 * 型パッケージに同梱する AI エージェント向けの資料(パッケージ内の名前 → repo 内の写し元)。
 * 利用者の node_modules からエージェントが見つけられるように同梱する
 */
export const AGENT_DOCS: Readonly<Record<string, string>> = {
  'llms.txt': 'llms.txt',
  'llms-full.txt': 'llms-full.txt',
  'AGENTS.md': 'examples/agent-context/AGENTS.md',
};

/** 生成して repo の prettier 設定で整形する */
export async function buildDistTypes(
  sources: readonly TypeSource[]
): Promise<string> {
  const config = await prettier.resolveConfig(EXAMPLES_OUTPUT);
  return prettier.format(generateDistTypes(sources), {
    ...config,
    parser: 'typescript',
  });
}

export function readTypeSources(dir: string = TYPES_DIR): TypeSource[] {
  return readdirSync(dir)
    .filter(name => name.endsWith('.d.ts'))
    .sort()
    .map(name => ({ name, text: readFileSync(path.join(dir, name), 'utf8') }));
}

/** 配布物のずれを文で返す。ずれが無ければ空配列 */
export function findDrift(input: {
  generated: string;
  committed: string | undefined;
  rootVersion: string;
  packageVersion: string;
}): string[] {
  const problems: string[] = [];
  if (input.committed !== input.generated) {
    problems.push(
      'examples/agent-context/mf-invoice-api.d.ts が src/@types からの生成結果と違う。npm run types:generate を実行して commit する'
    );
  }
  if (input.rootVersion !== input.packageVersion) {
    problems.push(
      `packages/mf-invoice-api-types/package.json の version (${input.packageVersion}) が root の version (${input.rootVersion}) と違う。npm run types:generate を実行して commit する`
    );
  }
  return problems;
}

/** 型パッケージの package.json の本文に root の version を写した本文を返す */
export function syncPackageVersion(
  packageJsonText: string,
  rootVersion: string
): string {
  const pkg = JSON.parse(packageJsonText) as Record<string, unknown>;
  return `${JSON.stringify({ ...pkg, version: rootVersion }, null, 2)}\n`;
}

function readVersion(packageJsonPath: string): string {
  return (
    JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string }
  ).version;
}

function readIfExists(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

async function main(args: readonly string[]): Promise<number> {
  const generated = await buildDistTypes(readTypeSources());
  if (args.includes('--check')) {
    const problems = findDrift({
      generated,
      committed: readIfExists(EXAMPLES_OUTPUT),
      rootVersion: readVersion(path.join(ROOT, 'package.json')),
      packageVersion: readVersion(path.join(PACKAGE_DIR, 'package.json')),
    });
    problems.forEach(p => console.error(p));
    return problems.length > 0 ? 1 : 0;
  }
  for (const output of [
    EXAMPLES_OUTPUT,
    path.join(PACKAGE_DIR, 'index.d.ts'),
  ]) {
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, generated);
    console.log(`wrote ${path.relative(ROOT, output)}`);
  }
  for (const [name, from] of Object.entries(AGENT_DOCS)) {
    writeFileSync(
      path.join(PACKAGE_DIR, name),
      readFileSync(path.join(ROOT, from), 'utf8')
    );
    console.log(`wrote ${path.relative(ROOT, path.join(PACKAGE_DIR, name))}`);
  }
  const packageJsonPath = path.join(PACKAGE_DIR, 'package.json');
  writeFileSync(
    packageJsonPath,
    syncPackageVersion(
      readFileSync(packageJsonPath, 'utf8'),
      readVersion(path.join(ROOT, 'package.json'))
    )
  );
  console.log(`wrote ${path.relative(ROOT, packageJsonPath)} (version)`);
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  });
}
