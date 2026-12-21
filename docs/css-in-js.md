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
- Treat `&` as the CSS-in-JS nesting shorthand, not as native CSS nesting.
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

Both produce the same `DocumentNode` shape, so the 4900 collector specs run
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
              └─ lint(code, postcssRoot, options, { filename, cssInJs })
                    └─ PostCssDocumentView
                          ├─ wrap PostCSS nodes (rules, at-rules, declarations)
                          ├─ flatten embedded roots (postcss-styled-syntax, postcss-html)
                          ├─ mask interpolations
                          ├─ parse selectors/preludes with CSSTree when possible
                          └─ append object-notation declarations
                    └─ collectors ──► Diagnostics (absolute offsets)
              └─ stylelint.utils.report({ start, end })
```

The complete source text (`input.document`, or the enclosing PostCSS
`Document`'s input) is used when a custom syntax slices `input.css` per embedded
style block (postcss-styled-syntax does this). Reporting uses explicit
`start`/`end` positions instead of node-relative indices, because
object-notation diagnostics can live outside the style block that stylelint
handed to the rule.

## Position mapping

PostCSS source positions are `{ line, column, offset? }` with 1-based lines and
columns. `PostCssDocumentView` converts them to offsets:

- use `offset` when PostCSS provides it (PostCSS ≥ 8.5),
- otherwise compute it from the source's line starts (older PostCSS used by
  stylelint 14/15).

All diagnostics are absolute offsets into the complete file. The stylelint
adapter converts them back to line/column with `createLocator`.

### Interpolations

Template literals keep their interpolations in the PostCSS text, for example:

```tsx
const A = styled.div`
  text-wrap: ${(p) => p.x} balance;
`;
```

The declaration value is `"${(p) => p.x} balance"`. Before a value or selector is
parsed, `maskInterpolations` replaces `${...}`, `#{...}` and `@{...}` with spaces
of exactly the same length. Offsets therefore stay valid, and the CSS around the
interpolation (`balance`) is still analysed. A declaration whose property name
contains an interpolation is skipped, because the property is unknown.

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
each object exactly once. A file that contains _only_ object notation has no
PostCSS root for stylelint to visit; use the core API (`lint` with the PostCSS
document) for that case.

### `&`

styled-components and emotion expand `&` themselves. A rule that sits directly
inside a component root is marked `cssInJs`, and the selector collector does not
report `selectors.nesting` for it. Native CSS files keep reporting nesting.

## Preprocessors

Because the stylelint adapter now walks the PostCSS AST of the configured
syntax, SCSS/Less/SugarSS constructs are preserved instead of being re-parsed as
plain CSS:

- `@if`/`@else`/`@each`/`@while` blocks are unknown at-rules. The at-rule
  fallback now recurses whenever a block contains style content (rules, at-rules
  or declarations), so declarations inside them are analysed with the enclosing
  rule context.
- SCSS variables (`$x: 1px`) and Less variables (`@x: 1px`) are skipped, as are
  interpolated property names.
- Preludes that CSSTree cannot parse (e.g. `@media #{$query}`) fall back to a
  `Raw` node: media-specific checks are skipped, but the block is still walked.
- SugarSS simply produces normal PostCSS declarations with correct positions.

Variable, mixin and function resolution is intentionally out of scope: the
values are not evaluated, and anything that cannot be parsed is skipped (with a
debug log where relevant).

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
- **Lenient fallbacks.** Unparseable preludes/values become `Raw` nodes and are
  still walked, so one exotic construct cannot hide a whole block.

## Limitations

- Object notation is only analysed for literal values. Variables, function
  calls, conditional expressions and spreads are skipped.
- A file containing only object notation is not visited by stylelint, because
  the custom syntax produces no root. The core API handles it.
- Regex literals in JavaScript are not masked; an object value containing a
  regex with braces/commas can confuse the object scanner (it degrades to
  skipping entries, never to wrong positions).
- `&` inside a rule nested in another rule is still reported as nesting; only
  rules directly inside a component (or an at-rule inside it) are treated as
  CSS-in-JS shorthand.
- Interpolated property names and at-rule preludes are not resolved.

## Performance

- The PostCSS view is a single linear walk; values/selectors are parsed with
  CSSTree exactly like the CSSTree view did.
- Object extraction is cached per source string (bounded to 10 entries), so
  one file with many styled components scans the JavaScript once.
- The 1000-rule regression test in `packages/stylelint-browser-compat` stays in
  the low hundreds of milliseconds on a developer machine.
