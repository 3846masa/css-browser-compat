# CSS-in-JS and preprocessor support

This document describes how `@3846masa/css-browser-compat` analyses CSS that is
embedded in JavaScript/TypeScript, and CSS dialects such as SCSS, Less and
SugarSS.

## Goals

- Analyse the AST the linter already produced instead of re-parsing its text.
- Support template literals and object notation of styled-components/emotion
  style CSS-in-JS.
- Keep every diagnostic position mapped to the original `.tsx`/`.scss`/`.vue`
  file, including around `${...}` interpolations.
- Treat `&` as the CSS-in-JS/preprocessor nesting shorthand, not as native CSS
  nesting.
- Never lose declarations hidden inside preprocessor control flow.
- Keep the existing CSSTree API (`@eslint/css`) working unchanged.

## Architecture

The core keeps its linter-independent design. Feature collectors only know
about a small "document view" (`packages/core/src/document.ts`):

```
linter AST ──► document view ──► collectFeatures ──► diagnoseFeature ──► Diagnostic[]
                    │                   │
                    │                   └─ at-rules / properties / selectors / types
                    └─ Declaration / Rule / AtRule / Root (postcss-like shape)
```

There are two implementations of the view:

| View                  | Input AST                   | Used by                     |
| --------------------- | --------------------------- | --------------------------- |
| `DocumentView`        | CSSTree `StyleSheet`        | `@eslint/css`, core API     |
| `PostCssDocumentView` | PostCSS `Root` / `Document` | stylelint + custom syntaxes |

Both produce the same `DocumentNode` shape, so the ~4900 collector specs run
against the same code no matter where the AST came from.

`lint(code, ast, options, context)` selects the view by AST shape:

- `ast.type === 'StyleSheet'` → `DocumentView`
- `ast.type === 'root' | 'document'` → `PostCssDocumentView`

The AST types are structural (`StyleSheetLike`, `PostCssRootLike`), so core does
not depend on `postcss` or `@eslint/css-tree` at runtime for typing. The ESLint
adapter still passes the CSSTree AST from `@eslint/css`; the stylelint adapter
passes the PostCSS root it receives.

## Data flow in the stylelint adapter

```
stylelint
  └─ postcss(customSyntax) ──► Root/Document + source positions
        └─ plugin/browser-compat (rule)
              └─ lint(code, postcssRoot, options, { filename, preprocessor? })
                    └─ PostCssDocumentView
                          ├─ wrap PostCSS nodes (rules, at-rules, declarations)
                          ├─ flatten embedded roots (postcss-styled-syntax, postcss-html)
                          ├─ classify preprocessor at-rules (inline / skip)
                          ├─ mask interpolations and variables
                          ├─ parse selectors/preludes with CSSTree when possible
                          └─ append object-notation declarations
                    └─ collectors ──► Diagnostics (absolute offsets)
              └─ stylelint.utils.report({ start, end })
```

The complete source text (`input.document`, or the enclosing PostCSS
`Document`'s input) is used when a custom syntax slices `input.css` per embedded
style block (postcss-styled-syntax does this). Reporting uses explicit
`start`/`end` positions instead of node-relative indices, because object-notation
diagnostics can live outside the style block that stylelint handed to the rule.

## Position mapping

PostCSS source positions are `{ line, column, offset? }` with 1-based lines and
columns. `PostCssDocumentView` converts them to offsets:

- use `offset` when PostCSS provides it (PostCSS ≥ 8.5),
- otherwise compute it from the source's line starts (older PostCSS used by
  stylelint 14/15).

All diagnostics are absolute offsets into the complete file. The stylelint
adapter converts them back to line/column with `createLocator`. A parity test in
`packages/core/tests/postcss_document.spec.ts` checks that the PostCSS view and
the CSSTree view return identical diagnostics for a plain-CSS corpus.

### Interpolations

Template literals keep their interpolations in the PostCSS text, for example:

```tsx
const A = styled.div`
  text-wrap: ${(p) => p.x} balance;
`;
```

The declaration value is `"${(p) => p.x} balance"`. Before a value or selector is
parsed, `maskInterpolations` replaces `${...}`, `#{...}` and `@{...}` with
same-length text. Offsets therefore stay valid, and the CSS around the
interpolation (`balance`) is still analysed.

Literal JS interpolations keep their content, so `${'rotate(45deg)'}` and
``${`1px solid red`}`` are checked as CSS too. `maskPreprocessorSyntax`
additionally masks Sass/Less variables (`$var`, `@var`) outside strings and
comments. A declaration whose property name contains an interpolation is
skipped, because the property is unknown.

## CSS-in-JS

### Template literals

The stylelint adapter supports any custom syntax that produces PostCSS nodes
with correct positions. `postcss-styled-syntax` is the recommended syntax for
styled-components/emotion; Vue/Svelte `<style>` blocks come from `postcss-html`.

`postcss-styled-syntax` represents each tagged template as an embedded PostCSS
root. The view flattens those roots into the surrounding document, so a root
that only contains declarations works like a rule body.

### Object notation

Object notation is not part of the CSS that PostCSS parses, so it is extracted
from the JavaScript source by `packages/core/src/css_in_js/object_notation.ts`:

```tsx
const A = styled.div({
  textWrap: 'balance',
  '&:hover': { color: 'red' },
  '@media (min-width: 1px)': { display: 'grid' },
});
```

The scanner:

1. masks strings, template literals and comments so keywords inside them are
   ignored (`maskNonCode`),
2. finds `styled.*`, `styled(...)`, `styled.attrs(...)` and `css(...)` / `css={{...}}`
   calls and matches their object braces,
3. splits the object into top-level entries and turns them into the same
   `Declaration`/`Rule`/`AtRule` nodes as parsed CSS:
   - camelCase keys become kebab-case properties,
   - nested objects become rules (or at-rules for `@...` keys),
   - arrays become fallback declarations,
   - string/number/template literals become values; anything that needs
     JavaScript evaluation is skipped and logged with `DEBUG=css-browser-compat`.

`Declaration.propEndIndex` keeps the diagnostic range on the original key even
when the normalised property is longer (`textWrap` → `text-wrap`).

Object entries are attached to the source regions around a styled template
(`raws.codeBefore`/`raws.codeAfter`), so a file with many components reports
each object exactly once.

### Object-only files

A file that contains only object notation has no PostCSS root for stylelint to
visit. `stylelint-browser-compat/css-in-js` exports `cssInJsSyntax`, a small
wrapper around `postcss-styled-syntax` that appends one empty root spanning the
whole source when there is no template root. The rule then finds the objects in
the surrounding JavaScript.

```js
import { cssInJsSyntax } from 'stylelint-browser-compat/css-in-js';

export default {
  customSyntax: cssInJsSyntax,
  plugins: ['stylelint-browser-compat'],
  rules: {
    'plugin/browser-compat': [true, { browserslist: ['iOS >= 15'] }],
  },
};
```

### `&`

styled-components and emotion expand `&` themselves, and preprocessors do too.
A rule below a CSS-in-JS component (or anywhere in a preprocessor document) is
marked `expandsNesting`, and the selector collector does not report
`selectors.nesting` for it. Native CSS files keep reporting nesting.

## Preprocessors

Because the stylelint adapter now walks the PostCSS AST of the configured
syntax, SCSS/Less/SugarSS constructs are preserved instead of being re-parsed as
plain CSS. `PostCssDocumentView` classifies preprocessor at-rules when the input
is a preprocessor (file extension `.scss`/`.less`/`.sass`/`.sss`/`.styl`, a
`<style lang="...">` block, or `context.preprocessor`):

| At-rules                                                                                                 | Treatment                                               |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `@if`, `@else`, `@each`, `@for`, `@while`, `@at-root`, `@mixin`, `@function`                             | Transparent: their contents are inlined into the parent |
| `@include`, `@extend`, `@use`, `@forward`, `@content`, `@return`, `@debug`, `@warn`, `@error`, `@plugin` | Skipped: no CSS can be derived statically               |
| Less variables (`@x: 1`) and mixin calls (`.mixin(4px)`)                                                 | Skipped                                                 |
| Everything else (`@media`, `@supports`, `@font-face`, ...)                                               | Analysed as normal CSS                                  |

This classification only runs for preprocessor inputs. `@mixin` and
`@function` are also standard CSS at-rules, so a plain `.css` file keeps
reporting them as CSS features.

Other preprocessor details:

- SCSS variables (`$x: 1px`) and interpolated property names are skipped.
- Preludes that CSSTree cannot parse (e.g. `@media #{$query}`) fall back to a
  `Raw` node: media-specific checks are skipped, but the block is still walked.
- SugarSS simply produces normal PostCSS declarations with correct positions.

Variable, mixin and function resolution is intentionally out of scope: the
values are not evaluated, and anything that cannot be parsed is skipped (with a
debug log where relevant). The debug log is enabled with
`DEBUG=css-browser-compat`; there is no `debug` rule option.

## What was integrated from each implementation

`css-in-js-flat` is the base. The following pieces were taken from
`css-in-js-poc` (directly or re-implemented on the flat architecture):

| Area                                | From | Notes                                                                                    |
| ----------------------------------- | ---- | ---------------------------------------------------------------------------------------- |
| PostCSS-backed document view        | flat | One view for structure, positions and object extraction                                  |
| AST-shape dispatch in `lint()`      | flat | `StyleSheet` vs PostCSS `root`/`document`                                                |
| Offset fallback from line/column    | flat | Keeps positions when PostCSS < 8.5 omits `offset`                                        |
| Explicit `start`/`end` reporting    | flat | Works outside the root handed to the rule                                                |
| Object-notation scanner             | flat | Single scanner producing document nodes directly                                         |
| Preprocessor at-rule classification | poc  | Re-implemented in the view, but gated to preprocessor inputs                             |
| Transparent/skipped at-rule lists   | poc  | Same sets as the POC                                                                     |
| Literal interpolation retention     | poc  | `${'rotate(45deg)'}` keeps its CSS content                                               |
| `$var` / `@var` masking             | poc  | Applied outside strings and comments                                                     |
| `&` suppression below a component   | poc  | Extended from "direct child" to every descendant                                         |
| Object-only stylelint path          | poc  | Re-implemented as a thin `cssInJsSyntax` wrapper instead of a second generation pipeline |
| CSSTree/PostCSS parity test         | poc  | Moved into `packages/core/tests/postcss_document.spec.ts`                                |
| Debug logging                       | flat | `DEBUG=css-browser-compat` instead of a `debug` option                                   |

Deliberately not integrated:

- the POC's `NormalizedRoot` + generic `DocumentView<Input>` contract and its
  large public API surface,
- the separate JS-source CSS-in-JS pipeline (`lintCssInJs`, generated CSS and
  per-character origin maps); object entries are converted to document nodes
  directly,
- automatic `px` insertion and vendor-prefix rewriting for object values,
- the `debug` rule option (kept as an environment variable to avoid changing
  the shared options schema).

## Why this design

- **Use the linter's AST.** Re-parsing PostCSS output with CSSTree lost
  custom-syntax constructs and positions (the cause of issue #1410). Walking the
  PostCSS tree keeps both.
- **Keep collectors unchanged.** The document view is the only new seam, so
  the existing feature detection and its 4900 tests stay valid.
- **Structural types instead of dependencies.** Core does not import PostCSS
  or any custom syntax; adapters pass their objects in.
- **Same-length masking.** It preserves offsets without an offset map, which
  keeps diagnostics exact around interpolations.
- **Small object-only wrapper.** Appending one empty root is enough because the
  view already scans the JavaScript around roots; no second CSS generation
  pipeline is needed.
- **Gated preprocessor classification.** It fixes `@mixin`/`@if` handling
  without changing plain-CSS behaviour.

## Limitations

- Object notation is only analysed for literal values. Variables, function
  calls, conditional expressions and spreads are skipped.
- Regex literals in JavaScript are not masked; an object value containing a
  regex with braces/commas can confuse the object scanner (it degrades to
  skipping entries, never to wrong positions).
- Interpolated property names and at-rule preludes are not resolved.
- Preprocessor variables, mixins and functions are not evaluated.
- `@include { ... }` content blocks are skipped with the whole directive.
- The `cssInJsSyntax` export requires `postcss-styled-syntax` to be installed.

## Performance

- The PostCSS view is a single linear walk; values/selectors are parsed with
  CSSTree exactly like the CSSTree view did.
- Object extraction is cached per source string (bounded to 10 entries), so
  one file with many styled components scans the JavaScript once.
- The 1000-rule regression test in `packages/stylelint-browser-compat` runs
  well below its 1 s threshold: about 10 ms warm (PostCSS view) and about
  130 ms on the first run, which includes module initialisation. The CSSTree
  path is around 7 ms warm, so the PostCSS view costs roughly 1.3x.

## Testing

- `packages/core/tests` - CSSTree collector specs plus PostCSS view, masking,
  object notation and parity tests.
- `packages/stylelint-browser-compat/tests/stylelint.spec.ts` - stylelint 14,
  14.16, 15, 16, 17 and 18 with postcss-styled-syntax, postcss-scss,
  postcss-less, SugarSS, postcss-html (Vue/Svelte) and `cssInJsSyntax`.
- `packages/eslint-plugin-css-browser-compat/tests` - the `@eslint/css` path.
