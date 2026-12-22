# Limitations

[日本語版](./LIMITATIONS.ja.md)

This package is a thin stylelint adapter around [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core). The detection limitations - which CSS features can and cannot be inferred from syntax - are documented in the core package:

- [packages/core/LIMITATIONS.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.md)

## Adapter-specific limitations

- Only CSS syntax is analyzed. DOM state, runtime layout, and browser internals are not visible.
- The adapter serializes the PostCSS AST produced by the configured custom syntax to CSS text, parses it with `@eslint/css-tree`, and maps diagnostics back to the original file through a per-character origin map. Constructs CSSTree cannot parse are recovered or dropped, even if PostCSS preserved them.
- CSS-in-JS object notation (`styled.div({...})`, `css({...})`) is expanded to CSS by the adapter. Only literal values are analyzed: variables, function calls, conditional expressions and spreads are skipped.
- `&` is not reported as native nesting anywhere below a CSS-in-JS component or in a preprocessor document (styled-components, emotion, Sass and Less expand it themselves). The adapter passes this suppression to core as feature-id metadata; plain CSS keeps reporting it.
- Object-only files are not supported through stylelint: postcss-styled-syntax creates no PostCSS root for object notation, so the rule is never called.
- Preprocessor control flow (`@if`, `@each`, `@mixin`, ...) is inlined and directive-only at-rules (`@include`, `@use`, ...) are skipped when the input is detected as a preprocessor. `@mixin` and `@function` in plain CSS are still reported as CSS at-rules.
- Interpolated property names (`${x}: red`) are skipped because the property is unknown.
- Options are validated with the core zod schema. Invalid options are reported by stylelint's option validation.
- The browserslist configuration is resolved from the linted file's path when stylelint provides it; otherwise browserslist uses its default query.
- Expected input errors from core (invalid AST, no supported browser targets, nesting limit) are reported as file-level warnings instead of aborting the run.
- No autofix is provided.
