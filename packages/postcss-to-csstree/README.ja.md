# @3846masa/postcss-to-csstree

[English](./README.md)

PostCSS AST を、[`@3846masa/css-browser-compat`](../core) が使う CSSTree 互換 AST に変換します。CSS の方言や CSS-in-JS テンプレートを、元のソース位置を保ったまま解析できるようにするためのパッケージです。

## インストール

```bash
$ npm install @3846masa/postcss-to-csstree @eslint/css-tree postcss
```

## 使い方

```ts
import { convert } from '@3846masa/postcss-to-csstree';
import { lint } from '@3846masa/css-browser-compat';

// postcssRoot は stylelint や postcss().process(...) が作ったもの
const ast = convert(postcssRoot, { nesting: 'reference' });
const diagnostics = lint(sourceCode, ast, { browserslist: ['iOS >= 15'] });
```

`convert()` は PostCSS の `Root` と `Document` を受け取ります。宣言のみの root（styled テンプレート本体）にも対応します。

### オプション

- `nesting` (`'native' | 'reference'`、デフォルト `'native'`)
  - `native` は `&` を CSSTree の `NestingSelector` として残します（ネイティブ CSS ネスト）。
  - `reference` は `&` を CSS-in-JS / プリプロセッサの親参照として扱い、`selectors.nesting` を報告しません。

### stylelint ヘルパー

`convertFromStylelint(postcssRoot, postcssResult)` は custom syntax を判定し、`&` をネイティブネストまたは親参照として解釈して、Root 基準の `{ ast, code }` を返します。plain CSS の場合は `null` を返します。stylelint アダプタはこのヘルパーへの薄い配線だけです。

## 対応内容

- 補間（`${...}`、`#{...}`、`@{...}`）は同じ長さの空白でマスクし、すべての offset を保ちます。
- SCSS/Less の変数、mixin、関数は CSS と誤認せずスキップします。
- 値・セレクタ・at-rule prelude は `@eslint/css-tree` でパースし、失敗した断片は `Raw` にフォールバックします。
- 位置は元のドキュメント（custom syntax が提供する場合は `input.document`）における絶対的な `{ offset, line, column }` です。

## 関連パッケージ

- [`@3846masa/css-browser-compat`](../core) - linter 非依存の検出ロジック
- [`stylelint-browser-compat`](../stylelint-browser-compat) - stylelint アダプタ

## ライセンス

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
