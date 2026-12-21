import { describe, expect, test } from 'vitest';

import { emitCssObjectEntries } from '../../src/css_in_js';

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
