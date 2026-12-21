# 制限事項

[English](./LIMITATIONS.md)

このパッケージは [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core) の薄い stylelint アダプタです。検出の制限（どの CSS 機能を構文から推論できるか）は core パッケージに記載しています。

- [packages/core/LIMITATIONS.ja.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.ja.md)

## アダプタ固有の制限

- CSS 構文のみを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
- アダプタは設定されたカスタム構文の PostCSS AST を CSS テキストにシリアライズし、`@eslint/css-tree` で再パースして、文字単位の origin map で元ファイルの位置に戻します。PostCSS が保持していても CSSTree が解析できない構文は復帰されるか落とされます。
- CSS-in-JS の object 記法（`styled.div({...})`、`css({...})`）はアダプタが CSS に展開します。リテラル値のみが対象で、変数・関数呼び出し・条件式・スプレッドはスキップします。
- `&` は CSS-in-JS コンポーネント配下と preprocessor ドキュメントでは native nesting として報告しません（styled-components、emotion、Sass、Less が自ら展開するため）。アダプタはこの抑制を feature id のメタデータとして core に渡し、素の CSS では従来どおり報告します。
- object 記法だけのファイルは `stylelint-browser-compat/css-in-js` のカスタム構文（`cssInJsSyntax`）が必要です。ルールが訪問できる空の root を追加します。
- preprocessor と判定された入力では、制御構文（`@if`、`@each`、`@mixin` など）の中身をインライン化し、ディレクティブのみの at-rule（`@include`、`@use` など）をスキップします。素の CSS の `@mixin` / `@function` は CSS の at-rule として報告します。
- プロパティ名が補間されている場合（`${x}: red`）はプロパティが不明なためスキップします。
- オプションは core の zod スキーマで検証します。不正なオプションは stylelint のオプション検証で報告されます。
- browserslist の設定は、stylelint が対象ファイルのパスを渡す場合そのパスから解決します。渡さない場合は browserslist のデフォルトクエリを使います。
- core の想定内の入力エラー（不正な AST、対応ブラウザなし、ネスト上限）は、実行全体を止めずにファイル単位の警告として報告されます。
- autofix はありません。
