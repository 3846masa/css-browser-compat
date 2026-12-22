# CSS-in-JS and preprocessor support

This document describes how CSS embedded in JavaScript/TypeScript, and CSS
dialects such as SCSS, Less and SugarSS, are analysed.

## Goals

- The shared implementation (feature extraction) sees **one context only: a
  CSSTree AST**.
- Every difference between linters and syntaxes is absorbed by the adapters.
- Diagnostic positions still point into the original `.tsx`/`.scss`/`.vue`
  file, including around `${...}` interpolations.
- `&` that a CSS-in-JS library or a preprocessor expands is not reported as
  native CSS nesting.
- The existing CSSTree API (`@eslint/css`) keeps working unchanged.

## Architecture

```
@eslint/css (ESLint)                      stylelint customSyntax
  CSSTree StyleSheet AST                   PostCSS Root / Document
        │                                        │
        │                                        ▼
        │                          stylelint-browser-compat adapter
        │                          (src/postcss_adapter.ts)
        │                           1. mask interpolations / variables
        │                           2. classify preprocessor at-rules
        │                           3. expand object notation to CSS
        │                           4. serialize with an origin map
        │                           5. wrap declaration-only roots
        │                                        │
        │                          masked CSS text + origin map
        │                          + suppressed feature ids
        ▼                                        ▼
  @3846masa/css-browser-compat core (src/core.ts)
    CSSTree parse (adapter) → collectFeatures → diagnoseFeature
                              │
                              └─ at-rules / properties / selectors / types
                                        │
                                        ▼
                              Diagnostic { start, end, featureId, message }
                                        │
                    ┌───────────────────┴───────────────────┐
                    ▼                                       ▼
        ESLint: createLocator(code)          stylelint: origin map → line/column
```

The common layer only knows `StyleSheetLike` (a structural CSSTree
`StyleSheet`) plus two pieces of metadata: the filename for browserslist and a
list of suppressed feature ids. It has no PostCSS, CSS-in-JS or preprocessor
branch.

## Responsibility split

| Concern                          | core                                 | stylelint adapter                        | ESLint adapter                 |
| -------------------------------- | ------------------------------------ | ---------------------------------------- | ------------------------------ |
| AST acquisition                  | -                                    | PostCSS root/document from custom syntax | CSSTree AST from `@eslint/css` |
| Interpolation / variable masking | -                                    | `css_in_js.ts`                           | -                              |
| Preprocessor at-rule handling    | -                                    | `postcss_adapter.ts`                     | -                              |
| Object-notation expansion        | -                                    | `css_in_js.ts`                           | -                              |
| Serialization and position map   | -                                    | `postcss_adapter.ts`                     | -                              |
| Feature extraction               | `collect_features.ts` and collectors | -                                        | -                              |
| Option validation                | `options.ts`                         | -                                        | -                              |
| Suppression metadata             | filters by feature id                | decides which ids to suppress            | -                              |
| Offset → line/column             | `createLocator`                      | `createLocator`                          | `createLocator`                |

## Core contract

```ts
lint(code: string, ast: StyleSheetLike, options?: unknown, context?: LintContext): Diagnostic[]

type LintContext = {
  filename?: string;
  suppressedFeatureIds?: readonly string[];
};
```

`suppressedFeatureIds` is plain metadata: core removes diagnostics whose
`featureId` is listed. The stylelint adapter uses it for `selectors.nesting`
when `&` is expanded by the toolchain. Core never inspects the syntax to decide
this.

## Stylelint adapter pipeline

`adaptPostCssRoot(source, postcssRoot, { cssInJs?, preprocessor? })` returns:

```ts
{
  ast: StyleSheetLike;   // parsed from `code`
  code: string;          // serialized, masked CSS
  origins: number[];     // generated offset → original source offset
  suppressedFeatureIds: string[];
}
```

### 1. Masking

Before serialization, every node's value, selector and at-rule params are
masked with same-length text:

- `${...}` / `#{...}` / `@{...}` become spaces,
- literal JS interpolations keep their CSS content
  (`${'rotate(45deg)'}`, ``${`1px solid red`}``, `${8}`),
- `$var` / `@var` become spaces outside strings and comments,
- line breaks are preserved.

Because the length never changes, the origin of every character stays known.

### 2. Preprocessor classification

Only when the input is detected as a preprocessor (`.scss`, `.less`, `.sass`,
`.sss`, `.styl`, a `<style lang="...">` block, or `context.preprocessor`):

| At-rules                                                                                                 | Treatment                         |
| -------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `@if`, `@else`, `@each`, `@for`, `@while`, `@at-root`, `@mixin`, `@function`                             | Transparent: contents are inlined |
| `@include`, `@extend`, `@use`, `@forward`, `@content`, `@return`, `@debug`, `@warn`, `@error`, `@plugin` | Skipped                           |
| Less variables (`@x: 1`) and mixin calls (`.mixin(4px)`)                                                 | Skipped                           |
| Everything else (`@media`, `@supports`, `@font-face`, ...)                                               | Serialized as CSS                 |

Inlining at the top level wraps the contents in a synthetic rule so the
result stays valid CSS. `@mixin` and `@function` are also standard CSS
at-rules, so plain `.css` files keep reporting them.

### 3. Object-notation expansion

`css_in_js.ts` parses the JavaScript/TypeScript source with
`@babel/parser` (JSX + TypeScript plugins) and walks the AST for `styled.*`,
`styled(...)`, `styled.attrs(...)`, `css(...)` and `css={{...}}` calls whose
argument is an object literal. Keys are normalized (`textWrap` → `text-Wrap`,
which the document view lowercases), nested objects become rules or at-rules,
arrays become fallback declarations and literal values become declarations.

`emitCssObjectEntries` edits the source in place with magic-string instead of
generating a new CSS string:

- quotes are removed, the object's own braces are reused,
- a `-` is inserted before uppercase letters of property names,
- `,` separators become `;`,
- the call wrapper (`css(`, `styled.div(`, ...) is removed.

Entries are only expanded for the source region that belongs to the current
root (`raws.codeBefore` / `raws.codeAfter`), so a file with many components
reports each object once.

### 4. Serialization and source map

The adapter does not build a new string node by node. It starts from the
original file in a `MagicString` and only removes or overwrites what is not
CSS:

- declarations keep their PostCSS text; values are masked and the statement
  is terminated with `;`,
- rules keep their selector (masked), braces and children,
- at-rules keep their header (params masked) and block,
- preprocessor control flow is inlined or skipped (see below),
- comments and PreCSS variables are dropped.

Everything that stays in the output keeps its original characters, so
`magicString.generateMap({ hires: true })` produces a standard high-resolution
source map for free. PostCSS positions without `offset` (older PostCSS used by
stylelint 14/15) are resolved from line starts.

### 5. Declaration-only and styled roots

A PostCSS root that only contains declarations (or that comes from
postcss-styled-syntax) is wrapped in a synthetic `*{ ... }` rule. Without this,
CSSTree drops a stylesheet that starts with bare declarations.

### 6. Position mapping

After `lint()` returns diagnostics in generated coordinates, the adapter
converts each offset to line/column with `createLocator` and asks
`@jridgewell/trace-mapping` (`originalPositionFor`) for the original position.
The stylelint rule reports those explicit `start`/`end` positions. This also
works for diagnostics that lie outside the style block stylelint handed to the
rule.

### 7. Suppression

`selectors.nesting` is suppressed when the document is CSS-in-JS (filename or
styled-syntax markers) or a preprocessor. Plain CSS keeps reporting native
nesting.

## Parity and performance

- `packages/stylelint-browser-compat/tests/postcss_adapter.spec.ts` compares
  the adapter path with the plain CSSTree path on a plain-CSS corpus: the
  diagnostics (including start/end) must be identical.
- issue #1410 is tested through stylelint: the styled result must equal the
  result of the same CSS in a `.css` file.
- 1000 rules are measured in `tests/stylelint.spec.ts` with a 1 s bound. On a
  developer machine the adapter path (serialize + parse + lint) takes about
  11 ms, against about 7 ms for the plain CSSTree path (roughly 1.5x). The
  absolute cost is far below the bound.

## Adapter design alternatives

Several ways to feed the stylelint adapter into the shared CSSTree extraction
were considered. Line counts are for `packages/stylelint-browser-compat/src`
(a) and (b) were rejected before implementation, (c) and (d) were prototyped,
and the last row is the adopted design.

| Approach                                         | Source lines                        | Files     | Public API      | Testability                                      | Performance                  | Maintainability                      | Limitations                                                                       |
| ------------------------------------------------ | ----------------------------------- | --------- | --------------- | ------------------------------------------------ | ---------------------------- | ------------------------------------ | --------------------------------------------------------------------------------- |
| a. Emit features directly from a PostCSS visitor | would duplicate the collectors      | -         | unchanged       | low: every feature needs a second implementation | fast                         | low: two detection paths             | adapters drift apart                                                              |
| b. Work on source text and ranges only           | -                                   | -         | unchanged       | medium                                           | fast                         | medium                               | parent context (media depth, display, writing mode) is lost                       |
| c. Lean on PostCSS `walk*` helpers               | -                                   | -         | unchanged       | high                                             | same                         | good                                 | helpers cannot express nesting context or positions; a serializer is still needed |
| d. Serialize + CSSTree re-parse + source map     | 1008                                | 3         | unchanged       | high: one AST, one extraction                    | about 11.2 ms per 1000 rules | good: one core path                  | CSSTree recovery limits, source map                                               |
| e. Move the adapter into core                    | core would grow by about 1000 lines | 1 package | larger core API | high                                             | same                         | poor: breaks the single-context core | core depends on PostCSS                                                           |
| f. Table-driven handlers                         | similar to d                        | 4         | unchanged       | high                                             | same                         | marginal                             | the switch is already a table; no real reduction                                  |

The adopted design is (d) with magic-string: the adapter edits the original
text into CSS and lets the standard source-map machinery do the mapping, and the
shared extraction only sees a CSSTree stylesheet. (c) is used inside it
(PostCSS provides the nodes and their positions), while (a), (b) and (e) would
either duplicate detection or bring syntax context back into the common layer.

## Library reuse options

Reusing an existing library was considered for each remaining part of the
adapter. "Lines saved" is against the 1008 source lines of the adopted design.

| Option                                              | Lines saved      | Added dependency                     | Maintainability                   | Testability                                                  | Decision                                                                                                            |
| --------------------------------------------------- | ---------------- | ------------------------------------ | --------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| PostCSS node types and `source` positions           | about 35         | none (PostCSS is already a peer)     | high: no structural copy          | high                                                         | adopted                                                                                                             |
| `magic-string` for the generated CSS + source map   | about 60         | magic-string                         | high: no hand-written origin list | high                                                         | adopted: it generates a standard `hires` map from in-place edits                                                    |
| `@jridgewell/trace-mapping` for the consumer        | about 30         | @jridgewell/trace-mapping            | high: standard consumer           | high                                                         | adopted                                                                                                             |
| `@babel/parser` for object notation                 | about 180        | @babel/parser (+ @babel/types types) | high: full JS/TS/JSX parser       | high                                                         | adopted: replaces the hand-written JS scanner                                                                       |
| PostCSS `walkDecls` / `walkRules` / `walkAtRules`   | 0                | none                                 | medium                            | high                                                         | not adopted: the serializer needs ordered recursion, inlining and parent context, which flat walkers do not express |
| `@eslint/css-tree` parse contexts / lexer           | 0 in the adapter | none                                 | high                              | high                                                         | already used where it helps (selector and value parsing stays in core)                                              |
| `postcss-selector-parser`                           | 0                | new                                  | medium                            | medium                                                       | not adopted: selectors are parsed by CSSTree in the shared layer                                                    |
| `postcss-values-parser`                             | 0                | new                                  | medium                            | medium                                                       | not adopted: core already has a CSSTree value parser                                                                |
| `postcss-js`                                        | 0                | new                                  | medium                            | low: no source positions                                     | not adopted: it converts JS values to a new AST, losing the position map                                            |
| `@emotion/serialize` / `stylis` for object notation | up to about 60   | heavy                                | medium                            | low: no origin map, positions would have to be reconstructed | not adopted                                                                                                         |
| Acorn (or another JS parser) for object extraction  | up to about 300  | heavy, plus TS/JSX plugins           | medium                            | high                                                         | superseded by `@babel/parser`, which handles TSX without extra plugins                                              |
| Merge the two CSS-in-JS spec files                  | test-only        | none                                 | high                              | high                                                         | adopted                                                                                                             |

The adapter is 1008 source lines (3 files) after adopting magic-string,
trace-mapping and Babel. The 500-line target was not reached: the two inputs
(PostCSS structure with preprocessor semantics, and JavaScript object literals)
plus exact start/end mapping need both an editor and an object extractor. The
PostCSS/source-map adapter alone (`postcss_adapter.ts` + the stylelint rule) is
about 537 lines; the rest is the CSS-in-JS object helper. Dropping SugarSS brace
recovery, JSX object props or preprocessor classification would get closer, but
each is covered by a required behaviour.

## Limitations

- The adapter can only recover what CSSTree can parse from the serialized CSS.
  PostCSS-specific constructs that do not serialize to CSS may be lost.
- Object notation only handles literal values; variables, calls, conditions
  and spreads are skipped.
- Object-only files are not supported through stylelint: postcss-styled-syntax
  creates no PostCSS root for object notation, so the rule is never called.
- Regex literals in JavaScript are not masked when scanning object notation.
- Interpolated property names and at-rule preludes are not resolved.
- Preprocessor variables, mixins and functions are not evaluated.
- `@include { ... }` content blocks are skipped with the whole directive.

## Testing

- `packages/core/tests` - CSSTree collector specs, locator and suppression
  metadata.
- `packages/stylelint-browser-compat/tests` - adapter tests (object notation,
  masking, parity, preprocessor classification, offsets without `offset`) and
  stylelint integration on versions 14, 14.16, 15, 16, 17 and 18 with
  postcss-styled-syntax, postcss-scss, postcss-less, SugarSS, postcss-html
  (Vue/Svelte).
- `packages/eslint-plugin-css-browser-compat/tests` - the `@eslint/css` path.
