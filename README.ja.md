# @3846masa/css-browser-compat

[English](./README.md)

![@3846masa/css-browser-compat](docs/assets/ogp.png)

[![github sponsors](https://flat.badgen.net/badge/GitHub%20Sponsors/Support%20me%20%E2%9D%A4/ff69b4?icon=github)](https://github.com/sponsors/3846masa)
[![npm](https://flat.badgen.net/npm/v/stylelint-browser-compat)](https://www.npmjs.com/package/stylelint-browser-compat)
[![license](https://flat.badgen.net/badge/license/MIT/blue)](LICENSE)

stylelint と @eslint/css のための、CSS の互換性を検出するもう一つのチェッカーです。

ドキュメントツリーを走査し、各構文要素（セレクタ、at-rule の prelude、宣言と値）を、linter に依存しないロジックで [@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) と照合して解析します。薄いアダプタが同じ検出を stylelint と `@eslint/css` に提供します。

> [!NOTE]
> このプロジェクトはコーディングエージェントによって完全に構築されています。自己責任で使用してください。

## パッケージ

| パッケージ                                                                      | 説明                                                                |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`@3846masa/css-browser-compat`](packages/core)                                 | linter 非依存の CSS 機能検出                                        |
| [`@3846masa/postcss-to-csstree`](packages/postcss-to-csstree)                   | CSS 方言・CSS-in-JS 向けの PostCSS AST → CSSTree AST 変換           |
| [`stylelint-browser-compat`](packages/stylelint-browser-compat)                 | [stylelint](https://stylelint.io/) プラグイン                       |
| [`eslint-plugin-css-browser-compat`](packages/eslint-plugin-css-browser-compat) | ESLint 向け [@eslint/css](https://github.com/eslint/css) プラグイン |

## クイックスタート

### stylelint

```bash
$ npm install --dev stylelint stylelint-browser-compat @eslint/css-tree
```

```js
export default {
  plugins: ['stylelint-browser-compat'],
  rules: {
    'plugin/browser-compat': [
      true,
      {
        browserslist: ['last 2 versions'],
      },
    ],
  },
};
```

### @eslint/css

```bash
$ npm install --dev eslint @eslint/css eslint-plugin-css-browser-compat
```

```js
// eslint.config.js
import css from '@eslint/css';
import cssCompat from 'eslint-plugin-css-browser-compat';

export default [
  {
    files: ['**/*.css'],
    language: 'css/css',
    plugins: {
      css,
      'css-compat': cssCompat,
    },
    rules: {
      'css-compat/browser-compat': [
        'error',
        {
          browserslist: ['last 2 versions'],
        },
      ],
    },
  },
];
```

## オプション

どちらのアダプタも同じオプションを受け付けます。

- `browserslist`（文字列または配列、任意）
  - 対象ブラウザを指定する [browserslist クエリ](https://github.com/browserslist/browserslist#queries)を受け付けます。
  - linter がファイル名を渡す場合、browserslist は lint 対象ファイルからの相対で設定を解決します。渡さない場合はデフォルトのクエリを使います。
- `allow.features`（配列、任意）
  - 許可する feature id の配列です。完全一致なので、`at-rules.supports` を許可しても `at-rules.supports.font-tech` は許可されません。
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
  - ベンダープレフィックス付きの構文（プロパティ、関数、擬似要素、メディア特性、at-rule）と、プレフィックス付きの互換データを許可します。
  - デフォルトは `true`。

## コントリビューション

現在、外部からの pull request は受け付けていません。バグや要望は [GitHub Issues](https://github.com/3846masa/css-browser-compat/issues) から報告してください。

## ライセンス

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
