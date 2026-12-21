import { describe, expect, test } from 'vitest';

import { maskInterpolations, maskPreprocessorSyntax } from '../../src/css_in_js/mask_interpolations';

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
