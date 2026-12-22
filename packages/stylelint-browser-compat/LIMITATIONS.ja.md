# 制限事項

[English](./LIMITATIONS.md)

このパッケージは [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core) の薄い stylelint アダプタです。検出の制限（どの CSS 機能を構文から推論できるか）は core パッケージに記載しています。

- [packages/core/LIMITATIONS.ja.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.ja.md)

## アダプタ固有の制限

- CSS 構文のみを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
- 診断はパースされた PostCSS の root に対して報告されます。検出はその root を source map 付きで CSS にシリアライズし、位置を元のファイルへ戻して行います。コメント、テンプレートリテラルの補間、プリプロセッサ専用の構文は同じ長さの空白でマスクされます。補間の内部だけに書かれた機能は検出できず、プリプロセッサの変数は解決せず、ネストしたプロパティも展開しません。宣言だけの root（CSS-in-JS）は合成した `a` ルールで包みます。`&` は stylis がビルド時に展開するため `selectors.nesting` として報告されます。必要なら `allow.features` で許可してください。CSS-in-JS の object 記法は core API（`lintCssObject`）でのみ利用できます。
- オプションは core の zod スキーマで検証します。不正なオプションは stylelint のオプション検証で報告されます。
- browserslist の設定は、stylelint が対象ファイルのパスを渡す場合そのパスから解決します。渡さない場合は browserslist のデフォルトクエリを使います。
- core の想定内の入力エラー（不正な AST、対応ブラウザなし、ネスト上限）は、実行全体を止めずにファイル単位の警告として報告されます。
- autofix はありません。
