# Limitations

[日本語版](./LIMITATIONS.ja.md)

This package is a thin stylelint adapter around [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core). The detection limitations - which CSS features can and cannot be inferred from syntax - are documented in the core package:

- [packages/core/LIMITATIONS.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.md)

## Adapter-specific limitations

- Only CSS syntax is analyzed. DOM state, runtime layout, and browser internals are not visible.
- Plain CSS is re-parsed from the original text with `@eslint/css-tree`. With a `customSyntax`, the PostCSS AST built by that syntax is converted with [`@3846masa/postcss-to-csstree`](../postcss-to-csstree) instead, so dialect constructs are preserved. Values, selectors and at-rule preludes are still parsed by `@eslint/css-tree`; unparsable fragments fall back to raw text.
- Variables, mixins and functions are not resolved. Preprocessor variables are masked and their declarations are skipped.
- In CSS-in-JS and preprocessor syntaxes, `&` is treated as a reference to the component or parent selector, so `selectors.nesting` is not reported for it. Style blocks extracted from HTML/Vue/Svelte keep native nesting semantics.
- Options are validated with the core zod schema. Invalid options are reported by stylelint's option validation.
- The browserslist configuration is resolved from the linted file's path when stylelint provides it; otherwise browserslist uses its default query.
- Expected input errors from core (invalid AST, no supported browser targets, nesting limit) are reported as file-level warnings instead of aborting the run.
- No autofix is provided.
