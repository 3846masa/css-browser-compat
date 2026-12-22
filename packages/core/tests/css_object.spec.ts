import { describe, expect, test } from 'vitest';

import { lintCssObject, stringifyCssObject } from '~/css_object';

describe('stringifyCssObject', () => {
  test('wraps a declaration-only object in a rule', () => {
    expect(stringifyCssObject({ color: 'red', marginTop: '1px' })).toBe('a {\n  color: red;\n  margin-top: 1px;\n}\n');
  });

  test('keeps custom properties and vendor prefixes', () => {
    expect(stringifyCssObject({ '--Foo': '1', msTransform: 'none', WebkitTransform: 'none' })).toContain('--Foo: 1;');
    expect(stringifyCssObject({ WebkitTransform: 'none' })).toContain('-webkit-transform: none;');
    expect(stringifyCssObject({ msTransform: 'none' })).toContain('-ms-transform: none;');
  });

  test('expands arrays into repeated declarations', () => {
    expect(stringifyCssObject({ display: ['-webkit-box', 'flex'] })).toContain(
      'display: -webkit-box;\n  display: flex;',
    );
  });

  test('serializes nested selectors and at-rules', () => {
    const code = stringifyCssObject({
      '&:hover': { color: 'red' },
      '@media (min-width: 1px)': { display: 'grid' },
      color: 'red',
    });
    expect(code).toContain('&:hover {');
    expect(code).toContain('@media (min-width: 1px) {');
    expect(code).toContain('display: grid;');
  });

  test('does not wrap at-rule-only objects', () => {
    const code = stringifyCssObject({
      '@keyframes spin': { from: { opacity: 0 }, to: { opacity: 1 } },
    });
    expect(code).not.toContain('a {');
    expect(code).toContain('@keyframes spin {');
    expect(code).toContain('opacity: 0;');
  });

  test('skips null, undefined and booleans', () => {
    expect(stringifyCssObject({ color: 'red', display: false, gap: null, margin: void 0 })).toBe(
      'a {\n  color: red;\n}\n',
    );
  });
});

describe('lintCssObject', () => {
  test('reports features with offsets into the generated code', () => {
    const { code, diagnostics } = lintCssObject({ textWrap: 'balance' }, { browserslist: 'iOS >= 15' });
    const textWrap = diagnostics.find((diagnostic) => diagnostic.featureId === 'properties.text-wrap');
    if (textWrap == null) throw new Error('expected a properties.text-wrap diagnostic');
    expect(code.slice(textWrap.start, textWrap.end)).toBe('text-wrap');
  });

  test('reports nested selector features', () => {
    const { code, diagnostics } = lintCssObject({ '&:has(> p)': { color: 'red' } }, { browserslist: 'iOS >= 15' });
    const has = diagnostics.find((diagnostic) => diagnostic.featureId === 'selectors.has');
    if (has == null) throw new Error('expected a selectors.has diagnostic');
    expect(code.slice(has.start, has.end)).toMatch(/^:has/);
  });

  test('respects allow.features', () => {
    const without = lintCssObject({ '&:has(> p)': { color: 'red' } }, { browserslist: 'iOS >= 15' });
    expect(without.diagnostics.some((diagnostic) => diagnostic.featureId === 'selectors.has')).toBe(true);

    const withAllowed = lintCssObject(
      { '&:has(> p)': { color: 'red' } },
      { allow: { features: ['selectors.has'] }, browserslist: 'iOS >= 15' },
    );
    expect(withAllowed.diagnostics.some((diagnostic) => diagnostic.featureId === 'selectors.has')).toBe(false);
  });
});
