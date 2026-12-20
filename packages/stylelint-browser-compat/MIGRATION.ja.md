# v1 からの移行

[English](./MIGRATION.md)

v2 でもルール名とオプション名は同じですが、パッケージ構成、実行要件、報告メッセージの一部が変わっています。

## 要件

|                    | v1         | v2                                    |
| ------------------ | ---------- | ------------------------------------- |
| Node.js            | `>=20`     | `>=22`                                |
| モジュール形式     | CommonJS   | ESM のみ                              |
| `stylelint`        | `>=14.8.5` | `>=14.16.0`                           |
| `browserslist`     | peer 依存  | `@3846masa/css-browser-compat` に同梱 |
| `@eslint/css-tree` | -          | **新しい peer 依存**                  |

パッケージは ESM のみです。CommonJS の設定は `import()` を使うか、`stylelint.config.mjs` のような ESM 設定にリネームする必要があります。

## インストール

```diff
- npm install --dev browserslist stylelint stylelint-browser-compat
+ npm install --dev stylelint stylelint-browser-compat @eslint/css-tree
```

`browserslist` がこのプラグインのためだけに入っていたなら、依存から削除できます。

## 設定

ルール名は変わりません: `plugin/browser-compat`。

```diff
-module.exports = {
+export default {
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

オプション名はすべてそのままです: `browserslist`、`allow.features`、`allow.flagged`、`allow.partialImplementation`、`allow.prefix`。

## 挙動の変更

- **partial 実装はそのように報告されます。** partial 実装しかないターゲットでは、メッセージが `is not supported` ではなく `is partially supported in ...` になり、`@mdn/browser-compat-data` の notes が含まれます。許可するには `allow.partialImplementation: true` か、機能単位で `allow.features` を使います。
- **レイアウト context を `display` から検出します。** flex / grid のルールにある alignment・gap 系プロパティは `*.context_flex`、`*.flex_context`、`*.context_grid`、`*.grid_context` を報告することがあります。これらは v2 で新しく追加されたものなので、v1 で警告が出なかったルールで出るようになります。`allow.features` で id 指定して許可できます。
- 検出ロジックは ESLint アダプタと `@3846masa/css-browser-compat` を介して共有されているため、同じ CSS に対して両方のアダプタが同じ機能を報告します。

## 関連パッケージ

- [`@3846masa/css-browser-compat`](../core) - 共有の検出ロジック（自動でインストールされます）
- [`eslint-plugin-css-browser-compat`](../eslint-plugin-css-browser-compat) - `@eslint/css` アダプタ
