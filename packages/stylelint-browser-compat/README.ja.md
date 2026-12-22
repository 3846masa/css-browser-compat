# stylelint-browser-compat

[English](./README.md)

![stylelint-browser-compat](./docs/assets/ogp.png)

[![github sponsors](https://flat.badgen.net/badge/GitHub%20Sponsors/Support%20me%20%E2%9D%A4/ff69b4?icon=github)](https://github.com/sponsors/3846masa)
[![npm](https://flat.badgen.net/npm/v/stylelint-browser-compat)](https://www.npmjs.com/package/stylelint-browser-compat)
[![license](https://flat.badgen.net/badge/license/MIT/blue)](./LICENSE)

CSS 機能の互換性を検出する、もう一つの stylelint ルールです。

書いた CSS が対象ブラウザでサポートされているかを検査します。[@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) を使ってブラウザ対応を検出します。

> [!NOTE]
> このプロジェクトはコーディングエージェントによって完全に構築されています。自己責任で使用してください。

## インストール

```bash
$ npm install --dev stylelint stylelint-browser-compat @eslint/css-tree
```

v1 から移行する場合は [MIGRATION.ja.md](./MIGRATION.ja.md) を参照してください。

## 使い方

```js
export default {
  plugins: ['stylelint-browser-compat'],
  rules: {
    'plugin/browser-compat': [
      true,
      {
        allow: {
          features: ['at-rules.supports'],
          flagged: false,
          partialImplementation: false,
          prefix: true,
        },
        browserslist: ['last 2 versions'],
      },
    ],
  },
};
```

ルール名は `plugin/browser-compat` です。

### カスタム構文

stylelint の [`customSyntax`](https://stylelint.io/user-guide/configure#customsyntax) に対応しているため、CSS-in-JS やプリプロセッサのファイルも検査できます:

```js
export default {
  customSyntax: 'postcss-styled-syntax', // postcss-scss、postcss-less、sugarss、postcss-html など
  plugins: ['stylelint-browser-compat'],
  rules: {
    'plugin/browser-compat': [true, { browserslist: ['last 2 versions'] }],
  },
};
```

PostCSS のツリーは source map 付きで CSS にシリアライズされ、警告は元の位置に報告されます。検出できないものについては [LIMITATIONS.ja.md](./LIMITATIONS.ja.md) を参照してください。

## オプション

- `browserslist`（文字列または配列、任意）
  - 対象ブラウザを指定する [browserslist クエリ](https://github.com/browserslist/browserslist#queries)を受け付けます。
  - stylelint が対象ファイルのパスを渡す場合、browserslist はそのファイルからの相対で設定を解決します。渡さない場合はデフォルトのクエリを使います。
- `allow.features`（配列、任意）
  - 許可する feature id の配列です。
  - feature id は [@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) のものです。
    - 例えば `@supports` at-rule を使いたい場合は `at-rules.supports` を指定します。
  - 特定の機能を許可するにはこれを使い、すべての partial 実装を許可するには `allow.partialImplementation` を使います。
- `allow.flagged`（真偽値、任意）
  - ブラウザの機能フラグを有効にしたときに使える機能を許可します。
  - デフォルトは `false`。
- `allow.partialImplementation`（真偽値、任意）
  - partial 実装の機能を許可します。
  - 無効時、partial 実装しかないターゲットは「partially supported」として、[@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) の notes 付きで報告されます。
  - デフォルトは `false`。
- `allow.prefix`（真偽値、任意）
  - ベンダープレフィックス付きの構文を許可します。
  - デフォルトは `true`。

## 制限事項

[LIMITATIONS.ja.md](./LIMITATIONS.ja.md) を参照してください。

## 関連パッケージ

- [`@3846masa/css-browser-compat`](../core) - 共有の検出ロジック
- [`eslint-plugin-css-browser-compat`](../eslint-plugin-css-browser-compat) - ESLint アダプタ

## ライセンス

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
