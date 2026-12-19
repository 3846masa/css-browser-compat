# Migrating from v1

[日本語版](./MIGRATION.ja.md)

v2 keeps the rule name and the option names, but changes the package layout, the runtime requirements and some of the reported messages.

## Requirements

|                    | v1              | v2                                        |
| ------------------ | --------------- | ----------------------------------------- |
| Node.js            | `>=20`          | `>=22`                                    |
| Module format      | CommonJS        | ESM only                                  |
| `stylelint`        | `>=14.8.5`      | `>=14.16.0`                               |
| `browserslist`     | peer dependency | bundled in `@3846masa/css-browser-compat` |
| `@eslint/css-tree` | -               | **new peer dependency**                   |

The package is ESM only. A CommonJS config has to use `import()` or be renamed to an ESM config such as `stylelint.config.mjs`.

## Install

```diff
- npm install --dev browserslist stylelint stylelint-browser-compat
+ npm install --dev stylelint stylelint-browser-compat @eslint/css-tree
```

`browserslist` can be removed from your dependencies if it was only installed for this plugin.

## Configuration

The rule name is unchanged: `plugin/browser-compat`.

```diff
-module.exports = {
+export default {
   plugins: ['stylelint-browser-compat'],
   rules: {
     'plugin/browser-compat': [
       true,
       {
         allow: {
           features: ['at-rules.supports'],
           flagged: false,
           partialImplementation: false,
           prefix: true,
         },
         browserslist: ['last 2 versions'],
       },
     ],
   },
 };
```

All options keep their names: `browserslist`, `allow.features`, `allow.flagged`, `allow.partialImplementation` and `allow.prefix`.

## Behaviour changes

- **Partial implementations are now named as such.** When a target only partially implements a feature, the message says `is partially supported in ...` and includes the notes from `@mdn/browser-compat-data` instead of `is not supported`. Allow them with `allow.partialImplementation: true`, or allow individual features with `allow.features`.
- **Layout context is detected from `display`.** Alignment and gap properties in a flex or grid rule can report `*.context_flex`, `*.flex_context`, `*.context_grid` or `*.grid_context` features. These are new in v2, so a rule that was silent in v1 can report them now. Allow them by id with `allow.features`.
- The detection logic is shared with the ESLint adapter through `@3846masa/css-browser-compat`, so both adapters report the same features for the same CSS.

## Related packages

- [`@3846masa/css-browser-compat`](../core) - the shared detection logic (installed automatically)
- [`eslint-plugin-css-browser-compat`](../eslint-plugin-css-browser-compat) - the `@eslint/css` adapter
