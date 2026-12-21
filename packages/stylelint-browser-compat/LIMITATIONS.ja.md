# 制限事項

[English](./LIMITATIONS.md)

このパッケージは [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core) の薄い stylelint アダプタです。検出の制限（どの CSS 機能を構文から推論できるか）は core パッケージに記載しています。

- [packages/core/LIMITATIONS.ja.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.ja.md)

## アダプタ固有の制限

- CSS 構文のみを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
- 検出は stylelint がすでにパースした AST（設定されたカスタム構文の PostCSS root）を辿るため、SCSS、Less、SugarSS、Vue/Svelte の `<style>`、postcss-styled-syntax のノードと位置情報をそのまま使えます。標準の CSS ネストはサポートしています。
- CSS-in-JS の object 記法（`styled.div({...})`、`css({...})`）は JavaScript のソースから読み取ります。リテラル値のみが対象で、変数・関数呼び出し・条件式・スプレッドはスキップします。
- object 記法だけのファイルでは、カスタム構文がルール用の PostCSS root を作らないため stylelint がルールを呼びません。core API（PostCSS document を `lint` に渡す）では解析できます。
- object 記法は styled テンプレートの周囲のソースに紐付けられます。`&` を CSS-in-JS の省略記法として扱うのは、コンポーネント直下（またはその中の at-rule 直下）のルールのみです。別のルールに入れ子になった `&` は native nesting として報告されます。
- プロパティ名が補間されている場合（`${x}: red`）はプロパティが不明なためスキップします。
- オプションは core の zod スキーマで検証します。不正なオプションは stylelint のオプション検証で報告されます。
- browserslist の設定は、stylelint が対象ファイルのパスを渡す場合そのパスから解決します。渡さない場合は browserslist のデフォルトクエリを使います。
- core の想定内の入力エラー（不正な AST、対応ブラウザなし、ネスト上限）は、実行全体を止めずにファイル単位の警告として報告されます。
- autofix はありません。
