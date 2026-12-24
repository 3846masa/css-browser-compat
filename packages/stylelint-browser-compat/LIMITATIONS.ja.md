# 制限事項

[English](./LIMITATIONS.md)

このパッケージは [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core) の薄い stylelint アダプタです。検出の制限（どの CSS 機能を構文から推論できるか）は core パッケージに記載しています。

- [packages/core/LIMITATIONS.ja.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.ja.md)

## アダプタ固有の制限

- CSS 構文のみを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
- plain CSS は元のテキストを `@eslint/css-tree` で再パースします。`customSyntax` がある場合は、その構文が構築した PostCSS AST を [`@3846masa/postcss-to-csstree`](../postcss-to-csstree) で変換するため、方言の構文も保たれます。値・セレクタ・at-rule prelude は引き続き `@eslint/css-tree` でパースし、パースできない断片は生テキストにフォールバックします。
- 変数・mixin・関数は解決しません。プリプロセッサの変数はマスクされ、その宣言はスキップされます。
- CSS-in-JS とプリプロセッサの構文では `&` をコンポーネントや親セレクタへの参照として扱うため、`selectors.nesting` は報告しません。HTML/Vue/Svelte から抽出した style ブロックはネイティブのネストとして扱います。
- オプションは core の zod スキーマで検証します。不正なオプションは stylelint のオプション検証で報告されます。
- browserslist の設定は、stylelint が対象ファイルのパスを渡す場合そのパスから解決します。渡さない場合は browserslist のデフォルトクエリを使います。
- core の想定内の入力エラー（不正な AST、対応ブラウザなし、ネスト上限）は、実行全体を止めずにファイル単位の警告として報告されます。
- autofix はありません。
