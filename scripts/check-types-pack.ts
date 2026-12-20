/**
 * Copyright 2026 wywy LLC and contributors
 */
/// <reference types="node" />
/**
 * packages/mf-invoice-api-types の npm pack --dry-run --json の結果を読み、
 * パッケージの中身が想定のファイルだけかを確かめる。違えば exit 1。
 *
 * 使い方: npm run types:check-pack
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 型パッケージに入れてよいファイル */
export const EXPECTED_PACK_FILES: readonly string[] = [
  'AGENTS.md',
  'LICENSE',
  'README.md',
  'index.d.ts',
  'llms-full.txt',
  'llms.txt',
  'package.json',
];

/** 想定との差を文で返す。差が無ければ空配列 */
export function findPackProblems(files: readonly string[]): string[] {
  const actual = new Set(files);
  const missing = EXPECTED_PACK_FILES.filter(f => !actual.has(f));
  const unexpected = files.filter(f => !EXPECTED_PACK_FILES.includes(f));
  return [
    ...missing.map(f => `パッケージに ${f} が無い`),
    ...unexpected.map(f => `パッケージに想定外の ${f} が入る`),
  ];
}

/** npm pack --dry-run --json の出力からファイルの path を取り出す */
export function parsePackFiles(json: string): string[] {
  const result = JSON.parse(json) as { files: { path: string }[] }[];
  return result.flatMap(r => r.files.map(f => f.path)).sort();
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const packageDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../packages/mf-invoice-api-types'
  );
  const json = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: packageDir,
    encoding: 'utf8',
  });
  const files = parsePackFiles(json);
  const problems = findPackProblems(files);
  problems.forEach(p => console.error(p));
  if (problems.length === 0) console.log(`pack ok: ${files.join(', ')}`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
