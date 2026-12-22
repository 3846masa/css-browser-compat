# Limitations

[日本語版](./LIMITATIONS.ja.md)

This package is a thin stylelint adapter around [`@3846masa/css-browser-compat`](https://github.com/3846masa/css-browser-compat/tree/next/packages/core). The detection limitations - which CSS features can and cannot be inferred from syntax - are documented in the core package:

- [packages/core/LIMITATIONS.md](https://github.com/3846masa/css-browser-compat/blob/next/packages/core/LIMITATIONS.md)

## Adapter-specific limitations

- Only CSS syntax is analyzed. DOM state, runtime layout, and browser internals are not visible.
- Diagnostics are reported against the parsed PostCSS root. Detection runs on a CSS serialization of that root with a source map, so positions are mapped back to the original file. Comments, template-literal interpolations and preprocessor-only constructs are masked with same-length whitespace: features written only inside an interpolation cannot be detected, preprocessor variables are not resolved, and nested properties are not flattened. Declaration-only roots (CSS-in-JS) are wrapped in a synthetic `a` rule. `&` is reported as `selectors.nesting` because stylis expands it at build time; allow it with `allow.features` when needed. CSS-in-JS object notation is only available in the core API (`lintCssObject`).
- Options are validated with the core zod schema. Invalid options are reported by stylelint's option validation.
- The browserslist configuration is resolved from the linted file's path when stylelint provides it; otherwise browserslist uses its default query.
- Expected input errors from core (invalid AST, no supported browser targets, nesting limit) are reported as file-level warnings instead of aborting the run.
- No autofix is provided.
