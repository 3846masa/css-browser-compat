# Limitations

[日本語版](./LIMITATIONS.ja.md)

This package is a thin stylelint adapter around [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core). The detection limitations - which CSS features can and cannot be inferred from syntax - are documented in the core package:

- [packages/core/LIMITATIONS.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.md)

## Adapter-specific limitations

- Only CSS syntax is analyzed. DOM state, runtime layout, and browser internals are not visible.
- Detection walks the AST stylelint already parsed (the PostCSS root of the configured custom syntax), so SCSS, Less, SugarSS, Vue/Svelte `<style>` blocks and postcss-styled-syntax keep their own nodes and source positions. Standard CSS nesting is supported.
- CSS-in-JS object notation (`styled.div({...})`, `css({...})`) is read from the JavaScript source. Only literal values are analyzed: variables, function calls, conditional expressions and spreads are skipped.
- A file that contains only object notation is not visited by stylelint, because the custom syntax produces no PostCSS root for the rule. The core API (`lint` with the PostCSS document) handles that case.
- Object notation is attached to the source around a styled template. `&` is treated as CSS-in-JS shorthand only for rules directly inside a component (or an at-rule inside it); `&` in a rule nested inside another rule is still reported as native nesting.
- Interpolated property names (`${x}: red`) are skipped because the property is unknown.
- Options are validated with the core zod schema. Invalid options are reported by stylelint's option validation.
- The browserslist configuration is resolved from the linted file's path when stylelint provides it; otherwise browserslist uses its default query.
- Expected input errors from core (invalid AST, no supported browser targets, nesting limit) are reported as file-level warnings instead of aborting the run.
- No autofix is provided.
