# @3846masa/css-browser-compat

[English](./README.md)

![@3846masa/css-browser-compat](./docs/assets/ogp.png)

[![github sponsors](https://flat.badgen.net/badge/GitHub%20Sponsors/Support%20me%20%E2%9D%A4/ff69b4?icon=github)](https://github.com/sponsors/3846masa)
[![npm](https://flat.badgen.net/npm/v/@3846masa/css-browser-compat)](https://www.npmjs.com/package/@3846masa/css-browser-compat)
[![license](https://flat.badgen.net/badge/license/MIT/blue)](./LICENSE)

stylelint と ESLint のアダプタで共有される、CSS 互換性を検出するもう一つのチェッカーです。

> [!NOTE]
> このプロジェクトはコーディングエージェントによって完全に構築されています。自己責任で使用してください。

このパッケージは [CSSTree](https://github.com/csstree/csstree) 互換の AST（[`@eslint/css-tree`](https://github.com/eslint/csstree) のもの。`@eslint/css` も同じものを提供します）を受け取り、[@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) と照合します。特定の linter には依存しません。

## インストール

```bash
$ npm install @3846masa/css-browser-compat @eslint/css-tree
```

## 使い方

```ts
import * as csstree from '@eslint/css-tree';
import { createLocator, lint, messages } from '@3846masa/css-browser-compat';

const code = '#id {\n  transform: rotate(45deg);\n}\n';
const ast = csstree.parse(code, { positions: true }) as csstree.StyleSheet;

const diagnostics = lint(code, ast, {
  browserslist: 'ie 8',
});

const locator = createLocator(code);
for (const diagnostic of diagnostics) {
  const start = locator.toPosition(diagnostic.start);
  const end = locator.toPosition(diagnostic.end);
  console.log(`${start.line}:${start.column + 1}`, diagnostic.message, `(${diagnostic.featureId})`);
}
```

## API

### `lint(code, ast, options?, context?)`

`Diagnostic[]` を返します。

- `code`（`string`）- AST の元になったソーステキスト。
- `ast`（`StyleSheetLike`）- positions 付きでパースされた CSSTree 互換のスタイルシート（`@eslint/css-tree` や `@eslint/css` の AST）。
- `options` - アダプタと同じオプション（`browserslist`、`allow.features`、`allow.flagged`、`allow.partialImplementation`、`allow.prefix`）。
- `context.filename`（`string`、任意）- browserslist がファイルからの相対で設定を解決するために使います。

想定される入力エラー（解決できない browserslist クエリを含む）では、`INVALID_AST`、`INVALID_OPTIONS`、`BROWSERSLIST`、`NO_TARGETS`、`TOO_DEEP` などの `code` を持つ `CompatError` を投げます。

### `lintCssObject(object, options?, context?)`

CSS-in-JS のスタイル object を検査し、`{ code, diagnostics }` を返します。

- `object`（`CssObject`）- スタイル object。camelCase のキーは kebab-case になり、配列は同じ宣言の繰り返し（フォールバック）、ネストした object はネストしたルール（`&:hover`、`.child`、`@media ...`）になります。
- `options` / `context` - `lint` と同じです。
- `code` - 生成されたスタイルシート（object に宣言が含まれる場合は合成した `a` ルールで包まれます）。object には元のソーステキストがないため、`diagnostics` はこのコードへのオフセットです。

数値はそのまま出力されます（`px` は付けません）。詳しくは [LIMITATIONS.ja.md](./LIMITATIONS.ja.md) を参照してください。

### `stringifyCssObject(object)`

CSS-in-JS のスタイル object を、`lintCssObject` が使うスタイルシートへシリアライズします。

### `Diagnostic`

| フィールド      | 型       | 説明                                                              |
| --------------- | -------- | ----------------------------------------------------------------- |
| `start` / `end` | `number` | 報告された機能のソース上のオフセット                              |
| `featureId`     | `string` | `@mdn/browser-compat-data` の識別子（例: `properties.transform`） |
| `message`       | `string` | 人間が読めるメッセージ                                            |

### `createLocator(code)`

ソースオフセットを `{ line, column }` に変換します（`line` は 1 始まり、`column` は 0 始まり）。

### `validateOptions(input)`

共有オプションを検証します。`{ success: true, data }` または `{ success: false, error }` を返します。アダプタは、検証ライブラリに依存せずに設定を検証するためにこれを使います。

### `ruleOptionsJsonSchema`

同じオプションを JSON Schema にしたもの。設定を自前で検証する linter（ESLint の `meta.schema` など）向けです。

### `messages`

診断で使われるメッセージビルダー。

## アーキテクチャ

- `src/at-rules`、`src/properties`、`src/selectors`、`src/types` に機能コレクタがあります。linter 非依存の AST ビューを受け取り、ソースオフセット付きの機能を返します。
- `src/core.ts` が収集した機能を診断に変換します。
- テストは `tests` にあり、linter を起動せず [Vitest](https://vitest.dev/) で core に対して実行されます。AST はアダプタと同じ `@eslint/css-tree` でパースされます。

CSS 構文から何を検出できて何をできないかは [LIMITATIONS.ja.md](./LIMITATIONS.ja.md) を参照してください。

## ライセンス

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
