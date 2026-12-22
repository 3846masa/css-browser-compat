import path from 'node:path';

import html from 'postcss-html';
import less from 'postcss-less';
import scss from 'postcss-scss';
import styled from 'postcss-styled-syntax';
import stylelint from 'stylelint';
import sugarss from 'sugarss';
import { describe, expect, test } from 'vitest';

import { plugin } from '../src/rule';

type Warning = {
  column: number;
  endColumn: number | undefined;
  endLine: number | undefined;
  featureId: string;
  line: number;
};

const defaultOptions = { allow: { partialImplementation: true }, browserslist: ['iOS >= 15'] };

async function lint(
  code: string,
  customSyntax: unknown,
  options: unknown = defaultOptions,
  filename?: string,
): Promise<Warning[]> {
  const result = await stylelint.lint({
    code,
    ...(filename == null ? {} : { codeFilename: filename }),
    config: {
      customSyntax: customSyntax as never,
      plugins: [plugin],
      rules: {
        'plugin/browser-compat': [true, options],
      },
    },
  });

  return (result.results[0]?.warnings ?? []).map((warning) => ({
    column: warning.column,
    endColumn: warning.endColumn,
    endLine: warning.endLine,
    featureId: /\(featureId: ([^)]+)\)/.exec(warning.text)?.[1] ?? '',
    line: warning.line,
  }));
}

function find(warnings: Warning[], featureId: string): Warning | undefined {
  return warnings.find((warning) => warning.featureId === featureId);
}

describe('stylelint custom syntaxes', () => {
  test('reports styled-components template features at their original positions (#1410)', async () => {
    const code = `const A = styled.div\`
  text-wrap: balance;
\`;
const B = styled.div\`
  color: red;
  .x:has(> p) { color: red; }
\`;
`;
    const warnings = await lint(code, styled);

    expect(find(warnings, 'properties.text-wrap')).toMatchObject({
      column: 3,
      endColumn: 12,
      endLine: 2,
      line: 2,
    });
    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 5, endColumn: 14, endLine: 6, line: 6 });
  });

  test('keeps positions after a template interpolation', async () => {
    const code = `const A = styled.div\`
  margin: \${(p) => p.x}px;
  .x:has(> p) { text-wrap: balance; }
\`;
`;
    const warnings = await lint(code, styled);

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 5, endColumn: 14, endLine: 3, line: 3 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({
      column: 17,
      endColumn: 26,
      endLine: 3,
      line: 3,
    });
  });

  test('preserves lines across a multi-line interpolation', async () => {
    const code = `const A = styled.div\`
  margin: \${(p) => {
    return p.x;
  }}px;
  .x:has(> p) { color: red; }
\`;
`;
    const warnings = await lint(code, styled);

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 5, line: 5 });
  });

  test('lints declaration-only styled roots', async () => {
    const warnings = await lint('const A = styled.div`\n  text-wrap: balance;\n`;\n', styled);

    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 3, endColumn: 12, endLine: 2, line: 2 });
  });

  test('lints SCSS after variables, mixins and line comments', async () => {
    const code = `$c: red;
@mixin foo($x) {
  color: $x;
}
.a {
  // line comment
  @include foo(blue);
  &:has(> p) { text-wrap: balance; }
  .b { margin: 1px + 2px; }
}
`;
    const warnings = await lint(code, scss);

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 4, endColumn: 13, endLine: 8, line: 8 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 16, endColumn: 25, endLine: 8, line: 8 });
  });

  test('lints Less after variables and mixins', async () => {
    const code = `@c: red;
.mixin(@x) { color: @x; }
.a {
  // line comment
  .mixin(blue);
  &:has(> p) { text-wrap: balance; }
  @media screen { color: @c; }
}
`;
    const warnings = await lint(code, less);

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 4, endColumn: 13, endLine: 6, line: 6 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 16, endColumn: 25, endLine: 6, line: 6 });
  });

  test('lints SugarSS with inserted braces and semicolons', async () => {
    const code = `.a
  color: red
  &:has(> p)
    text-wrap: balance
`;
    const warnings = await lint(code, sugarss);

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 4, endColumn: 13, endLine: 3, line: 3 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 5, endColumn: 14, endLine: 4, line: 4 });
  });

  test('lints Vue style blocks', async () => {
    const code = `<template><p class="x">hi</p></template>
<style scoped>
.a:has(> p) {
  text-wrap: balance;
}
</style>
`;
    // postcss-html exports a function with parse/stringify properties; older
    // stylelint versions only accept a plain Syntax object.
    const warnings = await lint(code, { parse: html.parse, stringify: html.stringify });

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 3, endColumn: 12, endLine: 3, line: 3 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 3, endColumn: 12, endLine: 4, line: 4 });
  });

  test('lints Svelte style blocks', async () => {
    const code = `<script>let x = 1;</script>
<style>
.a:has(> p) {
  text-wrap: balance;
}
</style>
`;
    const warnings = await lint(
      code,
      { parse: html.parse, stringify: html.stringify },
      defaultOptions,
      path.join(import.meta.dirname, 'test.svelte'),
    );

    expect(find(warnings, 'selectors.has')).toMatchObject({ column: 3, endColumn: 12, endLine: 3, line: 3 });
    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ column: 3, endColumn: 12, endLine: 4, line: 4 });
  });

  test('keeps the block of an interpolation-only selector', async () => {
    const code = `const A = styled.div\`
  \${(p) => p.selector} { text-wrap: balance; }
\`;
`;
    const warnings = await lint(code, styled);

    expect(find(warnings, 'properties.text-wrap')).toMatchObject({ line: 2 });
  });

  test('reports & as nesting unless the feature is allowed', async () => {
    const code = `const A = styled.div\`
  &:hover { color: red; }
\`;
`;
    const reported = await lint(code, styled);
    expect(find(reported, 'selectors.nesting')).toBeDefined();

    const allowed = await lint(code, styled, {
      ...defaultOptions,
      allow: { ...defaultOptions.allow, features: ['selectors.nesting'] },
    });
    expect(find(allowed, 'selectors.nesting')).toBeUndefined();
  });
});
