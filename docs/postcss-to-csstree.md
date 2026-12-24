# PostCSS to CSSTree conversion

`@3846masa/postcss-to-csstree` turns the PostCSS AST that stylelint already built with a `customSyntax` into the CSSTree-compatible stylesheet AST consumed by `@3846masa/css-browser-compat`. It keeps CSS dialects and CSS-in-JS templates analysable without changing the core detection logic.

## Goals and non-goals

Goals:

- Map PostCSS nodes to CSSTree nodes while keeping exact source locations.
- Parse values, selectors and at-rule preludes with `@eslint/css-tree` so the existing feature collectors work unchanged.
- Survive non-standard syntax: mask interpolations, skip unresolved variables/mixins/functions, and fall back to `Raw`.
- Support declaration-only roots.

Non-goals:

- Resolving variables, mixins, imports or functions.
- Validating CSS or reproducing browser error recovery.
- Changing the ESLint adapter: `@eslint/css` already provides a CSSTree AST for plain CSS.

## Public API

```ts
import { convert, convertFromStylelint } from '@3846masa/postcss-to-csstree';
import type { ConvertOptions } from '@3846masa/postcss-to-csstree';

const ast = convert(postcssRoot, { nesting: 'native' });

// stylelint adapter helper; returns null for plain CSS
const converted = convertFromStylelint(postcssRoot, postcssResult);
```

- `convert(root, options?)` accepts a PostCSS `Root` or `Document` and returns a `csstree.StyleSheet` with absolute locations.
- `convertFromStylelint(root, result)` detects a custom syntax, chooses `&` semantics and returns `{ ast, code }` relative to the Root start. It returns `null` for plain CSS so the caller keeps its direct `@eslint/css-tree` parse.
- `ConvertOptions`: `nesting` (`'native' | 'reference'`) and `origin` (offset subtracted from locations; used by the stylelint helper).

## Data flow

```text
source file (JS/TS/Vue/Svelte/SCSS/...)
        |
        |  stylelint + customSyntax
        v
PostCSS AST (Document -> Root(s) -> Rule/Atrule/Declaration)
        |
        |  convertFromStylelint()
        |    - detect custom syntax
        |    - choose native vs reference `&`
        |    - slice code and locations to the Root
        v
convert()
  input.ts      read the source text, flatten Document/Root
  locator.ts    offset -> { offset, line, column }
  fragment.ts   parse a selector/value/prelude, mask it, place it
  nodes.ts      PostCSS node -> CSSTree node
  convert.ts    assemble the StyleSheet
        |
        v
CSSTree StyleSheet
        |
        |  lint(code, ast, options)
        v
Diagnostics -> stylelint warnings
```

## Node mapping

| PostCSS             | CSSTree                                                                    |
| ------------------- | -------------------------------------------------------------------------- |
| `Root` / `Document` | `StyleSheet` (Documents are flattened; declaration-only roots are allowed) |
| `Rule`              | `Rule` with a parsed `SelectorList` (or `Raw`) and a `Block`               |
| `AtRule`            | `Atrule` with a parsed `AtrulePrelude` (or `Raw`) and an optional `Block`  |
| `Declaration`       | `Declaration` with a parsed `Value` (or `Raw`)                             |
| `Comment`           | skipped                                                                    |

## Locations

PostCSS `source.start` / `source.end` offsets are the source of truth. `convert()` produces absolute CSSTree `loc` values with `offset`, 1-based `line` and 1-based `column`. Line/column lookup uses PostCSS's own `Input#fromOffset`, so it matches PostCSS exactly (including CRLF).

Fragments are parsed relative to their substring, then every node's offset is shifted by the fragment start and converted to a line/column in the source.

`convertFromStylelint()` is different on purpose: stylelint calls a rule once per `Root` inside a `Document`, and `index`/`endIndex` are relative to that Root. The helper subtracts the Root start from locations and returns `code.slice(rootStart)`, so the adapter can report diagnostics without any rebasing code of its own.

## Fragments and masking

Selectors, declaration values and at-rule preludes are parsed independently. `maskCss()` replaces these constructs with spaces of the same length, keeping newlines:

- `${...}`, `#{...}` and (for preprocessors) `@{...}` interpolation.
- `$name` (SCSS) and `@name` (Less) variable references.

Strings and comments are left untouched. Length preservation means the parsed AST still points at the original source, and an unresolved expression is not mistaken for a CSS keyword or function.

If a fragment still cannot be parsed, the converter returns a `Raw` node. The core's value and selector parsers have their own lenient fallbacks for `Raw`.

## Nesting semantics

`&` means either native CSS nesting or a reference to a styled component/preprocessor parent. `nesting: 'native'` keeps a CSSTree `NestingSelector`; `nesting: 'reference'` replaces it with a `Raw` token so `selectors.nesting` is not reported. The stylelint helper uses `reference` for CSS-in-JS and preprocessor syntaxes and `native` for HTML/Vue/Svelte style blocks.

## Skipped constructs

Skipped:

- Preprocessor variable declarations (`$x: 1px`) and Less variable at-rules (`@x: 1px`).
- `@mixin`, `@include`, `@function`, `@return`, `@extend`, `@use`, `@forward`, `@apply`, `@content`, `@debug`, `@warn`, `@error`.
- Unparsable selectors, values and at-rule preludes (kept as `Raw`).

Debug logging is not part of this package; it is added when needed.

## Adapter integration

`stylelint-browser-compat` keeps two paths:

1. Plain CSS: `@eslint/css-tree` parses the original CSS text (unchanged behaviour).
2. Custom syntax: `convertFromStylelint()` runs on the PostCSS AST and returns code/locations relative to the Root.

The adapter change is wiring only: import the helper, call it, and fall back to the existing parser when it returns `null`.

## Measurements

Measured on 2026-12-22, macOS arm64, Node 26.15.1, pnpm 12.29.0, Vitest 5.1.2. This table compares the debug-log removal against the previous state of this PR. "Existing code" is `packages/stylelint-browser-compat/src` plus `packages/core/src`; the branch base is commit `440f2218`.

| Metric                                 | Before                         | After                          |
| -------------------------------------- | ------------------------------ | ------------------------------ |
| Conversion package source              | 632 lines / 9 files            | 600 lines / 8 files            |
| stylelint adapter source               | 77 lines                       | 77 lines                       |
| Existing-code diff (adapter + core)    | +12 / -8 lines                 | +12 / -8 lines                 |
| Total package + adapter source         | 709 lines                      | 677 lines                      |
| Public API                             | 3 functions + 6 exported types | 2 functions + 3 exported types |
| Converter functions                    | 48                             | 47                             |
| Largest converter function             | 26 lines (`maskCss`)           | 26 lines (`maskCss`)           |
| Max complexity per function            | 9                              | 9                              |
| Complexity total                       | 170                            | 168                            |
| Conversion, 1000 rules (10-run median) | 5.52 ms                        | 5.48 ms                        |
| Converter tests                        | 85                             | 75                             |
| stylelint tests (6 versions)           | 108                            | 108                            |

Complexity is ESLint's `complexity` metric. Baseline-adjusted (complexity - functions) it is 122 before and 121 after.

The single-run Vitest performance guard is noisy (10.9-12.2 ms across runs), while the warmed 10-run median above is stable. Removing `convertObject` does not touch the conversion hot path.

Public API before: `convert`, `convertObject`, `convertFromStylelint` and 6 types. After: `convert`, `convertFromStylelint` and 3 types (`ConvertOptions`, `PostcssRootLike`, `StylelintConversion`).

The 1000-rule fixture has a `:has()` selector and two declarations per rule.

### Verification

| Check                                                   | Result      |
| ------------------------------------------------------- | ----------- |
| `postcss-to-csstree` unit tests                         | 75 passed   |
| `stylelint-browser-compat` tests (6 stylelint versions) | 108 passed  |
| `@3846masa/css-browser-compat` tests                    | 4911 passed |
| `eslint-plugin-css-browser-compat` tests                | 12 passed   |
| TypeScript (`tsc --noEmit`, converter + adapter)        | passed      |
| ESLint (converter + adapter)                            | passed      |
| Build (`tsdown`, converter + adapter)                   | passed      |
| publint / attw (`esm-only`)                             | passed      |

Location tests assert PostCSS `source.start` against CSSTree `loc`, exact source slices for values/selectors/preludes, and CRLF input. The #1410 test asserts the exact `2:3` and `6:5` warning positions. Every new test case has a single assertion.

## Acceptance example (issue #1410)

```js
// stylelint.config.cjs
module.exports = {
  customSyntax: require.resolve('postcss-styled-syntax'),
  plugins: ['stylelint-browser-compat'],
  rules: {
    'plugin/browser-compat': [true, { browserslist: ['iOS >= 15'], allow: { partialImplementation: true } }],
  },
};
```

```js
const A = styled.div`
  text-wrap: balance;
`;
const B = styled.div`
  color: red;
  .x:has(> p) {
    color: red;
  }
`;
```

Expected: `properties.text-wrap` at `2:3` (plus `properties.text-wrap.balance` at the same position) and `selectors.has` at `6:5`. Both are asserted in `packages/stylelint-browser-compat/tests/custom_syntax.spec.ts`.

## Limitations

- Values, selectors and preludes are still parsed by `@eslint/css-tree`; unsupported constructs become `Raw` and may yield fewer features.
- Variables, mixins and functions are never resolved.
- `&` semantics depend on syntax detection.

## Design story

The conversion reads as a pipeline. Each file owns one stage and each function has one job:

1. **Read the input** (`input.ts`): `readSource(root)` returns the original document text; `readRoots(root)` flattens a `Document` into `Root`s. Neither knows about CSS.
2. **Prepare for the adapter** (`stylelint.ts`): `convertFromStylelint(root, result)` decides whether this Root came from a custom syntax, chooses native or reference `&`, and returns code/locations relative to the Root. Plain CSS returns `null` so the adapter keeps its old parse path.
3. **Parse a fragment** (`fragment.ts`): `createFragmentParser(options)` returns `parse(text, start, kind)`. It masks unresolved syntax, asks CSSTree to parse, places the nodes back at absolute offsets, and only for selectors rewrites `&` in reference mode. A failure becomes a `Raw` node.
4. **Map a node** (`nodes.ts`): `createNodeConverter(options)` returns a converter. `convertNode` dispatches; `convertDeclaration`, `convertRule` and `convertAtRule` each build one CSSTree node type; `convertChildren` and `toCsstreeList` share list assembly.
5. **Locate** (`locator.ts`): `createLocator(code, origin)` returns a pure offset-to-location function backed by PostCSS's own `Input#fromOffset`.
6. **Assemble** (`convert.ts`): `convert(root, options)` wires the stages and returns the `StyleSheet`.

`mask.ts` is a small tokenizer: strings/comments are skipped, while interpolations and variables are blanked.

The split is deliberately by responsibility rather than by line count. Guards and early returns keep every function short (the largest is 26 lines) and the test files mirror the same stages: conversion, positions, nesting, fallback, mask, custom syntax and performance.
