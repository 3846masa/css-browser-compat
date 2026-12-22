# CSS-in-JS / preprocessor support via source maps

This document describes the source-map based reimplementation of CSS-in-JS and
preprocessor support (issue #1410). It was implemented from `main` only; no
existing CSS-in-JS branch or its documentation was consulted.

## Problem

v2 parsed `postcssRoot.source.input.css` again with `@eslint/css-tree`. With
`postcss-styled-syntax`, that input is only the body of one template literal:
a list of declarations plus nested rules, not a stylesheet. CSSTree's error
recovery dropped the top-level declarations and the rules after them, so no
features were reported. A top-level `&` was also treated as native CSS nesting,
which stylis would have expanded at build time.

## Design

The PostCSS AST produced by the configured `customSyntax` is the source of
truth. It is serialized to CSS text with [magic-string], the generated CSS is
parsed with CSSTree, feature extraction stays on the CSSTree AST, and
diagnostic offsets are mapped back to the original file with
[@jridgewell/trace-mapping].

[magic-string]: https://github.com/rich-harris/magic-string
[@jridgewell/trace-mapping]: https://github.com/jridgewell/trace-mapping

### Data flow (stylelint adapter)

```
PostCSS root (customSyntax)
  │
  ├─ keep the text of CSS nodes (selector, declaration, at-rule prelude,
  │  braces, semicolons) byte-for-byte
  ├─ mask everything else with same-length whitespace
  │    template-literal syntax, interpolations, $/@ variables, // comments
  ├─ insert missing braces/semicolons (SugarSS)
  ├─ wrap declaration-only roots in a synthetic `a { ... }`
  ▼
generated CSS + magic-string source map
  │
  ├─ CSSTree.parse(generated, { positions: true, onParseError: recover })
  └─ core lint()  ──►  Diagnostic[] in generated offsets
                          │
                          trace-mapping originalPositionFor()
                          ▼
                    Diagnostic[] in input.css offsets
                          │
                    stylelint.utils.report({ index, endIndex })
```

Masking is length preserving (only `\n` / `\r` are kept), so line and column
numbers never move. The source map is still generated in the standard format
and used for every diagnostic; if a generated position has no mapping (for
example inside inserted text), the fallback is the same-length arithmetic.

### Location handling

stylelint resolves `index` / `endIndex` against the root's input. For
`postcss-styled-syntax`, `postcss-html`, etc. the input is a slice of the
original file, while `root.source.start` points at the slice start in the
document. The adapter therefore returns offsets relative to
`root.source.input.css`; stylelint adds the root start and reports positions in
the original file. For start/end, the end is mapped as `map(end - 1) + 1` so an
exclusive end at a masking boundary stays exact.

### What is kept, masked, or sanitized

| Input                                | Handling                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| declarations                         | kept; `$prop` / Less `@var:` declarations are dropped                                                 |
| rule selectors                       | kept; `%placeholder` is blanked, mixin parameter lists and a trailing nested-property `:` are blanked |
| at-rule names and preludes           | kept; Less variable at-rules and mixin calls are dropped                                              |
| braces, semicolons                   | kept, or inserted when the syntax omits them (SugarSS)                                                |
| `${...}`, `#{...}`, `@{...}`         | masked with same-length whitespace                                                                    |
| `$var`, `@var`, `!default`/`!global` | masked inside values and preludes                                                                     |
| comments (`/* */`, `//`)             | masked                                                                                                |

Selectors are not rewritten structurally. In particular `&` stays `&`, so it is
reported as `selectors.nesting` (v2 behavior). There is intentionally **no new
suppression mechanism**: users allow it with the existing `allow.features`.

### Core API: object notation

`lintCssObject(object, options?, context?)` and `stringifyCssObject(object)` are
added to the core package (not to the linters). The object is serialized to a
stylesheet; objects that contain declarations (or a top-level `&`) are wrapped
in a synthetic `a` rule:

- camelCase keys become kebab-case (`marginTop` → `margin-top`,
  `WebkitTransform` → `-webkit-transform`, `msTransform` → `-ms-transform`),
- `--custom` properties are kept as written,
- arrays become repeated declarations (fallbacks),
- nested objects become nested rules (`&:hover`, `.child`, `@media ...`),
- `null`, `undefined` and booleans are skipped.

`lintCssObject` returns `{ code, diagnostics }`. Because an object has no source
text, diagnostics are offsets into the generated `code`.

### ESLint adapter

Unchanged: it keeps the `@eslint/css` CSSTree AST path and supports plain CSS
only. CSS-in-JS / preprocessors go through stylelint custom syntaxes.

## Measurements

### Lines and files

| Change                 | Count                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| New source files       | 2 (`stylelint-browser-compat/src/postcss.ts` 624 lines, `core/src/css_object.ts` 112 lines) |
| New test / type files  | 3 (`custom_syntax.spec.ts` 216, `css_object.spec.ts` 74, `syntaxes.d.ts` 3)                 |
| Modified tracked files | 14 (+225 / -18, including `pnpm-lock.yaml` +146)                                            |

### Public API

Added (core only):

- `lintCssObject(object, options?, context?)`
- `stringifyCssObject(object)`
- types `CssObject`, `CssObjectValue`, `CssObjectLintResult`

Everything else (`lint`, `createLocator`, `validateOptions`,
`ruleOptionsJsonSchema`, `messages`, `CompatError`, `Options`, `Diagnostic`,
...) is unchanged. The stylelint rule name and options are unchanged.

### Performance

Measured with `stylelint.lint` on Node 22, 1000 rules, iOS >= 15:

| Input                                                         | Warnings | Time   |
| ------------------------------------------------------------- | -------- | ------ |
| plain CSS (1000 rules)                                        | 1000     | 253 ms |
| styled-components template (1000 nested rules + declarations) | 1002     | 260 ms |

The serialization + source-map overhead is about 7 ms for 1000 rules; most of
the time is the existing CSSTree parse and feature collection.

### Tests

- core: 4490 files / 4933 tests passed
- stylelint adapter: 12 files / 102 tests passed (11 custom-syntax cases run
  against stylelint 14, 14.16, 15, 16, 17 and 18, plus the existing adapter
  cases)
- eslint adapter: 3 files / 12 tests passed

The stylelint cases cover `postcss-styled-syntax` (issue #1410 reproduction:
`2:3 properties.text-wrap`, `6:5 selectors.has`), `postcss-scss`,
`postcss-less`, `sugarss`, Vue and Svelte style blocks, interpolation masking,
declaration-only roots, and `allow.features`.

## Risks and limitations

The detailed user-facing list is in each package's `LIMITATIONS.md` /
`LIMITATIONS.ja.md`. The main risks are:

- **v1 differences.** v1 may have resolved interpolations or preprocessor
  values differently. Features written only inside an interpolation cannot be
  detected here, and preprocessor variables are not resolved.
- **`&` as nesting.** styled-components expands `&` with stylis at build time,
  but the CSS AST sees native nesting. `selectors.nesting` is reported unless
  the user allows it. This is deliberate (no new suppression option).
- **Synthetic wrapper.** Declaration-only roots are wrapped in `a { ... }`.
  Context heuristics that depend on the subject tag (e.g. block-level checks)
  see that wrapper.
- **Preprocessor semantics.** Both branches of `@if` are analyzed, mixin bodies
  are analyzed where they are defined, and Less variable at-rules / mixin calls
  are dropped rather than resolved.
- **Document syntaxes.** With `postcss-html` / `postcss-styled-syntax`, each
  style block or template is linted as its own root; context does not cross
  blocks.
- **Object notation.** Diagnostics point into generated CSS, numbers are not
  converted to `px`, and nested keys are always treated as selectors.
- **Memory.** The source map is generated with `hires: true`, so memory grows
  linearly with the input size.

## Reproducing

```bash
pnpm install
pnpm --filter @3846masa/css-browser-compat exec vitest run
pnpm --filter stylelint-browser-compat exec vitest run
pnpm --filter eslint-plugin-css-browser-compat exec vitest run
```
