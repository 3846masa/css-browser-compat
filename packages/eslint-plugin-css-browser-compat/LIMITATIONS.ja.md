# 制限事項

[English](./LIMITATIONS.md)

このパッケージは [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core) の薄い [`@eslint/css`](https://github.com/eslint/css) アダプタです。検出の制限（どの CSS 機能を構文から推論できるか）は core パッケージに記載しています。

- [packages/core/LIMITATIONS.ja.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.ja.md)

## アダプタ固有の制限

- CSS 構文のみを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
- plain な CSS のみを解析します。CSS-in-JS やプリプロセッサの構文はサポートしません。必要な場合は stylelint アダプタを custom syntax と組み合わせてください。
- ルールは `StyleSheet` ノードで 1 回だけ実行され、すべての診断をそこで報告します。CSS のパースエラーは ESLint 自身が報告し、core が例外を投げた場合は ESLint がルールエラーとして報告します。
- オプションは ESLint の `meta.schema`（core の zod スキーマから生成）と、実行時の core スキーマの両方で検証されます。不正なオプションは無視されずエラーになります。
- browserslist の設定は `context.filename` から解決します。
- fixer はありません。
