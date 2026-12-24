import { createRequire } from 'node:module';

import stylelint from 'stylelint';
import { beforeAll, describe, expect, test } from 'vitest';

import { plugin } from '../src/rule';

const require = createRequire(import.meta.url);
const styledSyntax = require.resolve('postcss-styled-syntax');
const htmlSyntax = require.resolve('postcss-html');

type Warning = {
  column: number;
  line: number;
  text: string;
};

async function lintWithSyntax(code: string, customSyntax: string, options: unknown): Promise<Warning[]> {
  const result = await stylelint.lint({
    code,
    config: {
      customSyntax,
      plugins: [plugin],
      rules: {
        'plugin/browser-compat': [true, options],
      },
    },
  });

  return (result.results[0]?.warnings ?? []).map((warning) => ({
    column: warning.column,
    line: warning.line,
    text: warning.text.replace(' (plugin/browser-compat)', ''),
  }));
}

function lintStyled(code: string, options: unknown): Promise<Warning[]> {
  return lintWithSyntax(code, styledSyntax, options);
}

function findByFeature(warnings: Warning[], featureId: string): Warning | undefined {
  return warnings.find((warning) => warning.text.includes(`featureId: ${featureId}`));
}

function hasFeature(warnings: Warning[], featureId: string): boolean {
  return findByFeature(warnings, featureId) != null;
}

const issueCode = [
  'const A = styled.div`',
  '  text-wrap: balance;',
  '`;',
  'const B = styled.div`',
  '  color: red;',
  '  .x:has(> p) { color: red; }',
  '`;',
].join('\n');

const issueOptions = {
  allow: { partialImplementation: true },
  browserslist: ['iOS >= 15'],
};

describe('issue #1410', () => {
  let warnings: Warning[] = [];

  beforeAll(async () => {
    warnings = await lintStyled(issueCode, issueOptions);
  });

  test('reports text-wrap at 2:3', () => {
    expect(findByFeature(warnings, 'properties.text-wrap')).toMatchObject({ column: 3, line: 2 });
  });

  test('reports has at 6:5', () => {
    expect(findByFeature(warnings, 'selectors.has')).toMatchObject({ column: 5, line: 6 });
  });

  test('reports the text-wrap feature id', () => {
    expect(findByFeature(warnings, 'properties.text-wrap')?.text).toContain('featureId: properties.text-wrap');
  });

  test('reports the has feature id', () => {
    expect(findByFeature(warnings, 'selectors.has')?.text).toContain('featureId: selectors.has');
  });
});

describe('allow options', () => {
  let warnings: Warning[] = [];

  beforeAll(async () => {
    warnings = await lintStyled(issueCode, {
      allow: {
        features: ['properties.text-wrap', 'properties.text-wrap.balance'],
        partialImplementation: true,
      },
      browserslist: ['iOS >= 15'],
    });
  });

  test('suppresses the allowed text-wrap feature', () => {
    expect(hasFeature(warnings, 'properties.text-wrap')).toBe(false);
  });

  test('keeps a feature that was not allowed', () => {
    expect(hasFeature(warnings, 'selectors.has')).toBe(true);
  });
});

describe('interpolation masking', () => {
  let warnings: Warning[] = [];

  beforeAll(async () => {
    const code = ['const A = styled.div`', '  color: ${brand};', '  .b { }', '  transform: rotate(1deg);', '`;'].join(
      '\n',
    );
    warnings = await lintStyled(code, { browserslist: 'ie 8' });
  });

  test('keeps declarations after a nested rule', () => {
    expect(hasFeature(warnings, 'properties.transform')).toBe(true);
  });

  test('does not report the interpolation text', () => {
    expect(warnings.every((warning) => !warning.text.includes('${brand}'))).toBe(true);
  });
});

describe('nesting semantics', () => {
  test('does not report & as native nesting in a styled template', async () => {
    const warnings = await lintStyled(['const A = styled.div`', '  &:hover { color: red; }', '`;'].join('\n'), {
      browserslist: 'ie 8',
    });

    expect(hasFeature(warnings, 'selectors.nesting')).toBe(false);
  });
});

describe('Vue style block', () => {
  let warnings: Warning[] = [];

  beforeAll(async () => {
    const code = [
      '<template><div /></template>',
      '<style>',
      '.a {',
      '  text-wrap: balance;',
      '  & b { color: red; }',
      '}',
      '</style>',
      '',
    ].join('\n');
    warnings = await lintWithSyntax(code, htmlSyntax, { browserslist: 'ie 8' });
  });

  test('reports text-wrap', () => {
    expect(hasFeature(warnings, 'properties.text-wrap')).toBe(true);
  });

  test('reports native nesting', () => {
    expect(hasFeature(warnings, 'selectors.nesting')).toBe(true);
  });

  test('reports text-wrap on line 4', () => {
    expect(findByFeature(warnings, 'properties.text-wrap')?.line).toBe(4);
  });
});
