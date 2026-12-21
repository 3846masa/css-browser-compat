import { describe, expect, test } from 'vitest';

import { extractCssObjectEntries } from '../../src/css_in_js/object_notation';
import type { CssObjectEntry } from '../../src/css_in_js/object_notation';

function declarations(entries: CssObjectEntry[]): Array<{ prop: string; value: string }> {
  const result: Array<{ prop: string; value: string }> = [];
  const visit = (list: CssObjectEntry[]): void => {
    for (const entry of list) {
      if (entry.type === 'decl') {
        result.push({ prop: entry.prop, value: entry.value });
      } else {
        visit(entry.children);
      }
    }
  };
  visit(entries);
  return result;
}

describe('extractCssObjectEntries', () => {
  test('extracts styled-components object notation', () => {
    const code = `const A = styled.div({
  textWrap: 'balance',
  '&:hover': { color: 'red' },
  ':has(> p)': { color: 'red' },
  '@media (min-width: 1px)': { display: 'grid' },
  zIndex: 1,
  '--x': '1px',
});
`;
    const entries = extractCssObjectEntries(code);

    expect(entries.map((entry) => entry.type)).toEqual(['decl', 'rule', 'rule', 'atrule', 'decl', 'decl']);
    expect(declarations(entries)).toEqual([
      { prop: 'text-wrap', value: 'balance' },
      { prop: 'color', value: 'red' },
      { prop: 'color', value: 'red' },
      { prop: 'display', value: 'grid' },
      { prop: 'z-index', value: '1' },
      { prop: '--x', value: '1px' },
    ]);

    const media = entries[3];
    expect(media).toMatchObject({ name: 'media', params: '(min-width: 1px)', type: 'atrule' });
  });

  test('reports source positions of keys and values', () => {
    const code = `styled.div({ textWrap: 'balance' });`;
    const [entry] = extractCssObjectEntries(code);

    expect(entry).toMatchObject({
      keyStart: code.indexOf('textWrap'),
      prop: 'text-wrap',
      type: 'decl',
      value: 'balance',
      valueStart: code.indexOf('balance'),
    });
    if (entry?.type !== 'decl') throw new Error('expected a declaration');
    expect(entry.keyEnd - entry.keyStart).toBe('textWrap'.length);
    expect(entry.valueEnd - entry.valueStart).toBe('balance'.length);
  });

  test('extracts css() calls and the JSX css prop', () => {
    expect(declarations(extractCssObjectEntries(`const a = css({ textWrap: 'balance' });`))).toEqual([
      { prop: 'text-wrap', value: 'balance' },
    ]);
    expect(declarations(extractCssObjectEntries(`const a = <div css={{ textWrap: 'balance' }} />;`))).toEqual([
      { prop: 'text-wrap', value: 'balance' },
    ]);
  });

  test('extracts styled() chains and skips attrs objects', () => {
    const entries = extractCssObjectEntries(`styled(Button).attrs({ role: 'button' })({ display: 'grid' });`);
    expect(declarations(entries)).toEqual([{ prop: 'display', value: 'grid' }]);
  });

  test('handles TypeScript generics', () => {
    const entries = extractCssObjectEntries(`styled.div<{ $open: boolean }>({ display: 'grid' });`);
    expect(declarations(entries)).toEqual([{ prop: 'display', value: 'grid' }]);
  });

  test('expands array fallbacks', () => {
    expect(declarations(extractCssObjectEntries(`css({ color: ['red', 'blue'] });`))).toEqual([
      { prop: 'color', value: 'red' },
      { prop: 'color', value: 'blue' },
    ]);
  });

  test('masks interpolations in values without moving offsets', () => {
    const code = 'css({ background: `linear-gradient(red, ${x})` });';
    const [entry] = extractCssObjectEntries(code);

    expect(entry).toMatchObject({ prop: 'background', type: 'decl' });
    if (entry?.type !== 'decl') throw new Error('expected a declaration');
    expect(entry.value).toBe('linear-gradient(red,     )');
    expect(entry.valueStart).toBe(code.indexOf('linear-gradient'));
  });

  test('ignores template literals, strings, comments and non-literal values', () => {
    expect(extractCssObjectEntries('styled.div`color: red;`')).toEqual([]);
    expect(extractCssObjectEntries(`const text = "css({ color: 'red' })";`)).toEqual([]);
    expect(extractCssObjectEntries(`// css({ color: 'red' })\nconst a = 1;`)).toEqual([]);
    expect(extractCssObjectEntries(`css({ color: theme.color, [key]: 'red', ...rest });`)).toEqual([]);
  });

  test('does not extract nested css() calls as top-level styles', () => {
    expect(extractCssObjectEntries(`styled.div({ color: css({ display: 'grid' }) });`)).toEqual([]);
  });
});
