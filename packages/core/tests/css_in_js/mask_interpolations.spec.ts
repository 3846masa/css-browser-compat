import { describe, expect, test } from 'vitest';

import { maskInterpolations } from '~/css_in_js/mask_interpolations';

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
});
