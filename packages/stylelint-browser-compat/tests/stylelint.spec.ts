import postcss from 'postcss';
import postcssHtml from 'postcss-html';
import less from 'postcss-less';
import scss from 'postcss-scss';
import styledSyntax from 'postcss-styled-syntax';
import stylelint from 'stylelint';
import sugarss from 'sugarss';
import { describe, expect, test } from 'vitest';
import { lint as lintCore } from '~/core';

import { cssInJsSyntax } from '../src/css_in_js_syntax';
import { plugin } from '../src/index';
import { adaptPostCssRoot, mapEnd, mapStart } from '../src/postcss_adapter';

const htmlSyntax = { parse: postcssHtml.parse, stringify: postcssHtml.stringify };

type LintOptions = {
  browserslist?: string | string[];
  filename?: string;
  syntax?: unknown;
};

const defaultOptions = { browserslist: 'ie 8' };

function lintRaw(code: string, options: LintOptions = {}) {
  const { filename = 'test.css', syntax, ...ruleOptions } = options;
  return stylelint.lint({
    code,
    codeFilename: filename,
    config: {
      ...(syntax == null ? {} : { customSyntax: syntax }),
      plugins: [plugin],
      rules: {
        'plugin/browser-compat': [true, ruleOptions],
      },
    },
  });
}

async function lint(code: string, options: LintOptions = {}) {
  const { filename = 'test.css', syntax, ...ruleOptions } = options;
  const result = await lintRaw(code, {
    ...(ruleOptions.browserslist == null ? defaultOptions : {}),
    ...ruleOptions,
    filename,
    syntax,
  });

  return result.results[0]?.warnings.map((warning) => ({
    column: warning.column,
    endColumn: warning.endColumn,
    endLine: warning.endLine,
    featureId: /\(featureId: ([^)]+)\)/.exec(warning.text)?.[1],
    line: warning.line,
    text: warning.text.replace(' (plugin/browser-compat)', ''),
  }));
}

describe('stylelint adapter', () => {
  test('reports features with their source ranges', async () => {
    await expect(lint('#id {\n  transform: rotate(45deg);\n}\n')).resolves.toEqual([
      {
        column: 3,
        endColumn: 12,
        endLine: 2,
        featureId: 'properties.transform',
        line: 2,
        text: '"transform" property is not supported in IE 8. See https://developer.mozilla.org/docs/Web/CSS/Reference/Properties/transform. (featureId: properties.transform)',
      },
      {
        column: 14,
        endColumn: 27,
        endLine: 2,
        featureId: 'types.transform-function.rotate',
        line: 2,
        text: '"rotate()" function is not supported in IE 8. See https://developer.mozilla.org/docs/Web/CSS/Reference/Values/transform-function/rotate. (featureId: types.transform-function.rotate)',
      },
      {
        column: 23,
        endColumn: 26,
        endLine: 2,
        featureId: 'types.angle.deg',
        line: 2,
        text: '"deg" unit is not supported in IE 8. See https://developer.mozilla.org/docs/Web/CSS/Reference/Values/angle. (featureId: types.angle.deg)',
      },
    ]);
  });

  test('handles implicit CSS nesting', async () => {
    const warnings = await lint('a {\n  .b {\n    transform: rotate(1deg);\n  }\n}\n');
    expect(warnings?.some((warning) => warning.text.includes('featureId: properties.transform'))).toBe(true);
  });

  test('keeps declarations after a nested rule', async () => {
    const warnings = await lint('a {\n  .b { }\n  transform: rotate(1deg);\n}\n');
    expect(warnings?.some((warning) => warning.text.includes('featureId: properties.transform'))).toBe(true);
  });

  test('reports invalid options', async () => {
    const result = await lintRaw('#id { }', { browserslist: 123 as never });
    const invalidOptions = result.results[0]?.invalidOptionWarnings ?? [];
    expect(invalidOptions.some((warning) => warning.text.includes('Invalid option'))).toBe(true);
  });

  test('reports browserslist resolution errors as a warning', async () => {
    const warnings = await lint('#id { }', { browserslist: 'ie 999' });
    expect(warnings?.some((warning) => warning.text.includes('999'))).toBe(true);
  });

  test('reports a query without supported targets as a warning', async () => {
    const warnings = await lint('#id { }', { browserslist: 'node 20' });
    expect(warnings?.some((warning) => warning.text.includes('No supported browser targets'))).toBe(true);
  });

  test.each([
    ['@media prelude', '@media screen { a { transform: rotate(1deg); } }', 'properties.transform'],
    ['@supports prelude', '@supports (display: grid) { a { color: red; } }', 'at-rules.supports'],
    ['@import prelude', '@import url(a.css) layer(x);', 'at-rules.import.layer'],
    ['@keyframes', '@keyframes x { from { transform: rotate(1deg); } }', 'properties.transform'],
    ['@font-face', '@font-face { src: url(x.woff2) format("woff2"); }', 'at-rules.font-face.WOFF_2'],
    ['@page', '@page { size: A4; }', 'at-rules.page.size'],
    [
      '@property',
      '@property --x { syntax: "<length>"; inherits: false; initial-value: 0px; }',
      'at-rules.property.syntax',
    ],
    ['@container', '@container (min-width: 1px) { a { color: red; } }', 'at-rules.container'],
  ])('keeps %s features from the PostCSS AST', async (_name, code, featureId) => {
    const warnings = await lint(code);
    expect(warnings?.map((warning) => warning.featureId)).toContain(featureId);
  });
});

const issueOptions = { allow: { partialImplementation: true }, browserslist: ['iOS >= 15'] };

describe('CSS-in-JS', () => {
  test('reproduces issue #1410 with postcss-styled-syntax', async () => {
    const code = `const A = styled.div\`
  text-wrap: balance;
\`;
const B = styled.div\`
  color: red;
  .x:has(> p) { color: red; }
\`;
`;
    const css = `a {
  text-wrap: balance;
}
b {
  color: red;
  .x:has(> p) { color: red; }
}
`;
    const styled = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: styledSyntax });
    const plain = await lint(css, issueOptions);

    // The same CSS inside a JS file must produce the same diagnostics.
    expect(styled?.map((warning) => warning.text)).toEqual(plain?.map((warning) => warning.text));

    expect(styled).toContainEqual(
      expect.objectContaining({
        column: 3,
        featureId: 'properties.text-wrap',
        line: 2,
      }),
    );
    expect(styled).toContainEqual(
      expect.objectContaining({
        column: 5,
        featureId: 'selectors.has',
        line: 6,
      }),
    );
  });

  test('keeps offsets around interpolations', async () => {
    const code = `const A = styled.div\`
  color: \${(p) => p.color};
  text-wrap: \${(p) => p.x} balance;
  \${media} { display: grid; }
\`;
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: styledSyntax });

    expect(warnings).toContainEqual(
      expect.objectContaining({
        column: 28,
        featureId: 'properties.text-wrap.balance',
        line: 3,
      }),
    );
  });

  test('does not report top-level & as native nesting', async () => {
    const code = `const A = styled.div\`
  & { color: red; }
  &:hover { text-wrap: balance; }
\`;
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: styledSyntax });

    expect(warnings?.some((warning) => warning.featureId === 'selectors.nesting')).toBe(false);
    expect(warnings?.some((warning) => warning.featureId === 'properties.text-wrap')).toBe(true);
  });

  test('still reports & as nesting in plain CSS', async () => {
    const warnings = await lint('a { &:hover { color: red; } }\n');
    expect(warnings?.some((warning) => warning.featureId === 'selectors.nesting')).toBe(true);
  });

  test('analyses object notation in styled-components files', async () => {
    const code = `const A = styled.div({
  textWrap: 'balance',
  ':has(> p)': { color: 'red' },
  '&:hover': { color: 'red' },
});
const C = styled.div\`
  color: red;
\`;
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: styledSyntax });

    expect(warnings).toContainEqual(expect.objectContaining({ column: 3, featureId: 'properties.text-wrap', line: 2 }));
    expect(warnings).toContainEqual(expect.objectContaining({ column: 4, featureId: 'selectors.has', line: 3 }));
    expect(warnings?.some((warning) => warning.featureId === 'selectors.nesting')).toBe(false);
  });

  test('suppresses & in nested rules of a CSS-in-JS component', async () => {
    const code = `const A = styled.div\`
  .x { &:hover { color: red; } }
\`;
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: styledSyntax });

    expect(warnings?.some((warning) => warning.featureId === 'selectors.nesting')).toBe(false);
  });

  test('keeps literal interpolations analysable', async () => {
    const code = `const A = styled.div\`
  transform: \${\`rotate(45deg)\`};
\`;
`;
    const warnings = await lint(code, { browserslist: 'ie 8', filename: 'e.tsx', syntax: styledSyntax });

    expect(warnings?.map((warning) => warning.featureId)).toContain('types.transform-function.rotate');
    expect(warnings?.map((warning) => warning.featureId)).toContain('types.angle.deg');
  });

  test('lints object-only files through the CSS-in-JS syntax', async () => {
    const code = `const A = styled.div({ textWrap: 'balance' });\n`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: cssInJsSyntax });

    expect(warnings).toContainEqual(
      expect.objectContaining({
        column: code.indexOf('textWrap') + 1,
        featureId: 'properties.text-wrap',
        line: 1,
      }),
    );
  });

  test('does not duplicate diagnostics when templates and objects are mixed', async () => {
    const code = `const A = styled.div({ textWrap: 'balance' });
const B = styled.div\`
  color: red;
\`;
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.tsx', syntax: cssInJsSyntax });

    expect(warnings?.filter((warning) => warning.featureId === 'properties.text-wrap')).toHaveLength(1);
  });

  test('analyses object-only documents through the core API', () => {
    const code = 'const A = styled.div({ textWrap: "balance" });\n';
    const adapted = adaptPostCssRoot(code, styledSyntax.parse(code), { cssInJs: true });
    const diagnostics = lintCore(adapted.code, adapted.ast, issueOptions, {
      suppressedFeatureIds: adapted.suppressedFeatureIds,
    }).map((diagnostic) => {
      const start = mapStart(adapted.origins, diagnostic.start);
      return { ...diagnostic, end: Math.max(start, mapEnd(adapted.origins, diagnostic.end)), start };
    });

    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        end: code.indexOf('textWrap') + 'textWrap'.length,
        featureId: 'properties.text-wrap',
        start: code.indexOf('textWrap'),
      }),
    );
  });
});

describe('preprocessors', () => {
  test('keeps declarations inside SCSS control flow', async () => {
    const code = `.a {
  @if $x {
    text-wrap: balance;
  }
}
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.scss', syntax: scss });
    expect(warnings).toContainEqual(expect.objectContaining({ column: 5, featureId: 'properties.text-wrap', line: 3 }));
  });

  test('keeps the block of an interpolated selector', async () => {
    const code = `.#{$name} {
  text-wrap: balance;
}
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.scss', syntax: scss });
    expect(warnings).toContainEqual(expect.objectContaining({ featureId: 'properties.text-wrap', line: 2 }));
  });

  test('does not report & as native nesting in preprocessors', async () => {
    const code = `.card {
  &:hover {
    text-wrap: balance;
  }
}
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.scss', syntax: scss });

    expect(warnings?.some((warning) => warning.featureId === 'selectors.nesting')).toBe(false);
  });

  test('does not report preprocessor at-rules as CSS features', async () => {
    const code = '@mixin m() { color: red; }\n';
    const warnings = await lint(code, { ...issueOptions, filename: 'e.scss', syntax: scss });

    expect(warnings?.some((warning) => warning.featureId === 'at-rules.mixin')).toBe(false);
  });

  test('still walks a block whose prelude cannot be parsed', async () => {
    const code = `@media #{$query} {
  .a {
    text-wrap: balance;
  }
}
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.scss', syntax: scss });
    expect(warnings).toContainEqual(expect.objectContaining({ column: 5, featureId: 'properties.text-wrap', line: 3 }));
  });

  test('reads Less mixins', async () => {
    const code = '.a { .m() { text-wrap: balance; } }\n';
    const warnings = await lint(code, { ...issueOptions, filename: 'e.less', syntax: less });
    expect(warnings).toContainEqual(
      expect.objectContaining({ column: 13, featureId: 'properties.text-wrap', line: 1 }),
    );
  });

  test('reads SugarSS', async () => {
    const code = '.a\n  text-wrap: balance\n';
    const warnings = await lint(code, { ...issueOptions, filename: 'e.sss', syntax: sugarss });
    expect(warnings).toContainEqual(expect.objectContaining({ column: 3, featureId: 'properties.text-wrap', line: 2 }));
  });

  test('reads Vue <style> blocks', async () => {
    const code = `<template><div /></template>
<style scoped>
.a {
  text-wrap: balance;
}
</style>
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.vue', syntax: htmlSyntax });
    expect(warnings).toContainEqual(expect.objectContaining({ column: 3, featureId: 'properties.text-wrap', line: 4 }));
  });

  test('reads Svelte <style> blocks', async () => {
    const code = `<script>let x = 1;</script>
<style>
.a {
  text-wrap: balance;
}
</style>
`;
    const warnings = await lint(code, { ...issueOptions, filename: 'e.svelte', syntax: htmlSyntax });
    expect(warnings).toContainEqual(expect.objectContaining({ column: 3, featureId: 'properties.text-wrap', line: 4 }));
  });
});

describe('performance', () => {
  test('handles 1000 rules in a practical time', () => {
    const code = Array.from({ length: 1000 }, (_, index) => `.a${String(index)} { text-wrap: balance; }`).join('\n');
    const root = postcss.parse(code);

    const started = performance.now();
    const adapted = adaptPostCssRoot(code, root);
    const diagnostics = lintCore(adapted.code, adapted.ast, issueOptions, {
      suppressedFeatureIds: adapted.suppressedFeatureIds,
    });
    const elapsed = performance.now() - started;

    expect(diagnostics.length).toBeGreaterThan(1000);
    expect(elapsed).toBeLessThan(1000);
  });
});
