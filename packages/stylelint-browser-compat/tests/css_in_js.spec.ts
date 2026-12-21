import { describe, expect, test } from 'vitest';

import { emitCssObjectEntries, maskInterpolations, maskPreprocessorSyntax } from '../src/css_in_js';

function newlineIndexes(text: string): number[] {
  const indexes: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      indexes.push(index);
    }
  }
  return indexes;
}

describe('maskInterpolations', () => {
  test('keeps the length and the surrounding text', () => {
    const input = 'text-wrap: ${(p) => p.value} balance;';
    const masked = maskInterpolations(input);

    expect(masked).toHaveLength(input.length);
    expect(masked.startsWith('text-wrap: ')).toBe(true);
    expect(masked.endsWith(' balance;')).toBe(true);
    expect(masked).not.toContain('$');
  });

  test.each([
    ['${x}', 'JS template'],
    ['#{x}', 'SCSS'],
    ['@{x}', 'Less'],
  ])('masks %s (%s)', (interpolation) => {
    expect(maskInterpolations(`color: ${interpolation};`)).toBe(`color: ${' '.repeat(interpolation.length)};`);
  });

  test('masks nested braces inside an interpolation', () => {
    const input = 'color: ${foo ? { a: 1 } : { b: 2 }};';
    const masked = maskInterpolations(input);

    expect(masked).toHaveLength(input.length);
    expect(masked).toBe(`color: ${' '.repeat(input.length - 'color: '.length - 1)};`);
  });

  test('keeps escaped interpolation prefixes', () => {
    expect(maskInterpolations('content: "\\${x}";')).toBe('content: "\\${x}";');
  });

  test('returns text without braces unchanged', () => {
    expect(maskInterpolations('color: red;')).toBe('color: red;');
  });

  test('keeps literal interpolations as CSS', () => {
    expect(maskInterpolations("color: ${'red'};")).toMatch(/^color: red +;$/);
    expect(maskInterpolations('transform: ${`rotate(1deg)`};')).toMatch(/^transform: rotate\(1deg\) +;$/);
    expect(maskInterpolations('${"color"}: red;')).toMatch(/^color +: red;$/);
    expect(maskInterpolations('width: ${8}px;')).toMatch(/^width: 8 +px;$/);
  });

  test('masks selector, property-name and at-rule prelude interpolations', () => {
    const selector = '.x ${selector} { color: red; }';
    const maskedSelector = maskInterpolations(selector);
    expect(maskedSelector).toHaveLength(selector.length);
    expect(maskedSelector.startsWith('.x ')).toBe(true);
    expect(maskedSelector.endsWith('{ color: red; }')).toBe(true);

    const property = '${prop}: red;';
    expect(maskInterpolations(property)).toBe(`${' '.repeat(property.indexOf(':'))}: red;`);

    const prelude = '@media ${query} { a { color: red; } }';
    const maskedPrelude = maskInterpolations(prelude);
    expect(maskedPrelude).toHaveLength(prelude.length);
    expect(maskedPrelude.endsWith(' { a { color: red; } }')).toBe(true);
  });

  test('preserves newlines inside interpolations', () => {
    const source = 'color: ${\n  (p) => p.color\n};';
    const masked = maskInterpolations(source);

    expect(masked).toHaveLength(source.length);
    expect(newlineIndexes(masked)).toEqual(newlineIndexes(source));
  });

  test('handles braces inside interpolation strings', () => {
    const source = "color: ${'}'};";
    const masked = maskInterpolations(source);

    expect(masked).toHaveLength(source.length);
    expect(masked.endsWith(';')).toBe(true);
  });
});

describe('maskPreprocessorSyntax', () => {
  test('masks preprocessor variables without changing the length', () => {
    const source = 'rotate(45deg) $extra #{ $prop } @less';
    const masked = maskPreprocessorSyntax(source);

    expect(masked).toHaveLength(source.length);
    expect(masked.startsWith('rotate(45deg)')).toBe(true);
    expect(masked).not.toContain('$extra');
    expect(masked).not.toContain('@less');
  });

  test('does not touch strings or comments', () => {
    const source = ['content: "$foo";', '/* @bar $baz */'].join('\n');
    expect(maskPreprocessorSyntax(source)).toBe(source);
  });
});

function generate(code: string, ranges: Array<{ end: number; start: number }> = [{ end: code.length, start: 0 }]) {
  const parts: string[] = [];
  const origins: number[] = [];
  emitCssObjectEntries(code, ranges, (text, origin) => {
    for (let index = 0; index < text.length; index += 1) {
      parts.push(text[index] as string);
      origins.push(origin(index));
    }
  });
  return { code: parts.join(''), origins };
}

describe('CSS object notation', () => {
  test('generates CSS from styled-components object notation', () => {
    const code = `const A = styled.div({
  textWrap: 'balance',
  '&:hover': { color: 'red' },
  ':has(> p)': { color: 'red' },
  '@media (min-width: 1px)': { display: 'grid' },
  zIndex: 1,
  '--x': '1px',
});
`;
    expect(generate(code).code).toBe(
      '*{text-wrap: balance;&:hover{color: red;}:has(> p){color: red;}@media (min-width: 1px){display: grid;}z-index: 1;--x: 1px;}',
    );
  });

  test('maps generated characters back to the key and value', () => {
    const code = `styled.div({ textWrap: 'balance' });`;
    const { code: generated, origins } = generate(code);
    const keyStart = code.indexOf('textWrap');
    const valueStart = code.indexOf('balance');

    const propStart = generated.indexOf('text-wrap');
    expect(origins[propStart]).toBe(keyStart);
    expect((origins[propStart + 'text-wrap'.length - 1] ?? 0) + 1).toBe(keyStart + 'textWrap'.length);

    const value = generated.indexOf('balance');
    expect(origins[value]).toBe(valueStart);
    expect((origins[value + 'balance'.length - 1] ?? 0) + 1).toBe(valueStart + 'balance'.length);
  });

  test('supports css() calls and the JSX css prop', () => {
    expect(generate(`const a = css({ textWrap: 'balance' });`).code).toBe('*{text-wrap: balance;}');
    expect(generate(`const a = <div css={{ textWrap: 'balance' }} />;`).code).toBe('*{text-wrap: balance;}');
  });

  test('supports styled() chains and skips attrs objects', () => {
    expect(generate(`styled(Button).attrs({ role: 'button' })({ display: 'grid' });`).code).toBe('*{display: grid;}');
  });

  test('supports TypeScript generics', () => {
    expect(generate(`styled.div<{ $open: boolean }>({ display: 'grid' });`).code).toBe('*{display: grid;}');
  });

  test('expands array fallbacks', () => {
    expect(generate(`css({ color: ['red', 'blue'] });`).code).toBe('*{color: red;color: blue;}');
  });

  test('masks interpolations in template values without moving offsets', () => {
    const code = 'css({ background: `linear-gradient(red, ${x})` });';
    const { code: generated, origins } = generate(code);
    const value = generated.indexOf('linear-gradient');

    expect(generated).toBe('*{background: linear-gradient(red,     );}');
    expect(origins[value]).toBe(code.indexOf('linear-gradient'));
  });

  test('ignores template literals, strings, comments and non-literal values', () => {
    expect(generate('styled.div`color: red;`').code).toBe('');
    expect(generate(`const text = "css({ color: 'red' })";`).code).toBe('');
    expect(generate(`// css({ color: 'red' })\nconst a = 1;`).code).toBe('');
    expect(generate(`css({ color: theme.color, [key]: 'red', ...rest });`).code).toBe('');
  });

  test('does not extract nested css() calls as top-level styles', () => {
    expect(generate(`styled.div({ color: css({ display: 'grid' }) });`).code).toBe('');
  });

  test('only generates objects that start inside the requested ranges', () => {
    const code = `const A = css({ color: 'red' });\nconst B = css({ display: 'grid' });\n`;
    const second = code.indexOf('const B');
    expect(generate(code, [{ end: code.length, start: second }]).code).toBe('*{display: grid;}');
  });
});
