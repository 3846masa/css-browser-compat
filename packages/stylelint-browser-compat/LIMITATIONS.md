# Limitations

[日本語版](./LIMITATIONS.ja.md)

This package is a thin stylelint adapter around [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core). The detection limitations - which CSS features can and cannot be inferred from syntax - are documented in the core package:

- [packages/core/LIMITATIONS.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.md)

## Adapter-specific limitations

- Only CSS syntax is analyzed. DOM state, runtime layout, and browser internals are not visible.
- Detection walks the AST stylelint already parsed (the PostCSS root of the configured custom syntax), so SCSS, Less, SugarSS, Vue/Svelte `<style>` blocks and postcss-styled-syntax keep their own nodes and source positions. Standard CSS nesting is supported.
- CSS-in-JS object notation (`styled.div({...})`, `css({...})`) is read from the JavaScript source. Only literal values are analyzed: variables, function calls, conditional expressions and spreads are skipped.
- `&` is not reported as native nesting anywhere below a CSS-in-JS component or in a preprocessor document (styled-components, emotion, Sass and Less expand it themselves). Plain CSS keeps reporting it.
- Object-only files need the `stylelint-browser-compat/css-in-js` custom syntax (`cssInJsSyntax`), which adds an empty root for the rule to visit. Plain `postcss-styled-syntax` only creates roots for template literals.
- Preprocessor control flow (`@if`, `@each`, `@mixin`, ...) is inlined and directive-only at-rules (`@include`, `@use`, ...) are skipped when the input is detected as a preprocessor. `@mixin` and `@function` in plain CSS are still reported as CSS at-rules.
- Interpolated property names (`${x}: red`) are skipped because the property is unknown.
- Options are validated with the core zod schema. Invalid options are reported by stylelint's option validation.
- The browserslist configuration is resolved from the linted file's path when stylelint provides it; otherwise browserslist uses its default query.
- Expected input errors from core (invalid AST, no supported browser targets, nesting limit) are reported as file-level warnings instead of aborting the run.
- No autofix is provided.
