# @3846masa/postcss-to-csstree

[日本語版](./README.ja.md)

Convert a PostCSS AST into the CSSTree-compatible AST used by [`@3846masa/css-browser-compat`](../core). This lets CSS dialects and CSS-in-JS templates be analysed while keeping their original source positions.

## Install

```bash
$ npm install @3846masa/postcss-to-csstree @eslint/css-tree postcss
```

## Usage

```ts
import { convert } from '@3846masa/postcss-to-csstree';
import { lint } from '@3846masa/css-browser-compat';

// postcssRoot comes from stylelint, postcss().process(...), etc.
const ast = convert(postcssRoot, { nesting: 'reference' });
const diagnostics = lint(sourceCode, ast, { browserslist: ['iOS >= 15'] });
```

`convert()` accepts a PostCSS `Root` or `Document`. Declaration-only roots (the body of a styled template) are supported.

### Options

- `nesting` (`'native' | 'reference'`, default `'native'`)
  - `native` keeps `&` as a CSSTree `NestingSelector` (native CSS nesting).
  - `reference` treats `&` as a CSS-in-JS/preprocessor parent reference, so `selectors.nesting` is not reported.

### stylelint helper

`convertFromStylelint(postcssRoot, postcssResult)` detects a custom syntax, chooses native or reference `&` semantics and returns `{ ast, code }` relative to the Root. It returns `null` for plain CSS. The stylelint adapter is a thin wiring layer around this helper.

## What is handled

- Interpolations (`${...}`, `#{...}`, `@{...}`) are masked with spaces of the same length, preserving every offset.
- SCSS/Less variables, mixins and functions are skipped instead of being misread as CSS.
- Values, selectors and at-rule preludes are parsed with `@eslint/css-tree`; unparsable fragments fall back to `Raw`.
- Locations are absolute `{ offset, line, column }` positions in the original document (`input.document` when a custom syntax provides it).

## Related packages

- [`@3846masa/css-browser-compat`](../core) - linter-independent detection
- [`stylelint-browser-compat`](../stylelint-browser-compat) - stylelint adapter

## License

[MIT (c) 3846masa](https://3846masa.mit-license.org/)
