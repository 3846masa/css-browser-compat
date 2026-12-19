# eslint-plugin-css-browser-compat

[English](./README.md)

![eslint-plugin-css-browser-compat](./docs/assets/ogp.png)

[![github sponsors](https://flat.badgen.net/badge/GitHub%20Sponsors/Support%20me%20%E2%9D%A4/ff69b4?icon=github)](https://github.com/sponsors/3846masa)
[![npm](https://flat.badgen.net/npm/v/eslint-plugin-css-browser-compat)](https://www.npmjs.com/package/eslint-plugin-css-browser-compat)
[![license](https://flat.badgen.net/badge/license/MIT/blue)](./LICENSE)

[@eslint/css](https://github.com/eslint/css) のための、CSS 機能の互換性を検出するもう一つの ESLint プラグインです。

書いた CSS が対象ブラウザでサポートされているかを検査します。[@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) を使ってブラウザ対応を検出します。

> [!NOTE]
> このプロジェクトはコーディングエージェントによって完全に構築されています。自己責任で使用してください。

## インストール

```bash
$ npm install --dev eslint @eslint/css eslint-plugin-css-browser-compat
```

## 使い方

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
  },
];
```

ルール名は `css-compat/browser-compat` です。

## オプション

- `browserslist`（文字列または配列、任意）
  - 対象ブラウザを指定する [browserslist クエリ](https://github.com/browserslist/browserslist#queries)を受け付けます。
  - ESLint が対象ファイルのパスを渡す場合、browserslist はそのファイルからの相対で設定を解決します。渡さない場合はデフォルトのクエリを使います。
- `allow.features`（配列、任意）
  - 許可する機能の配列です。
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
  - ベンダープレフィックス付きの機能を許可します。
  - デフォルトは `true`。

## 制限事項

[LIMITATIONS.ja.md](./LIMITATIONS.ja.md) を参照してください。

## 関連パッケージ

- [`@3846masa/css-browser-compat`](../core) - 共有の検出ロジック
- [`stylelint-browser-compat`](../stylelint-browser-compat) - stylelint アダプタ

## ライセンス

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
