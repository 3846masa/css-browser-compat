import { describe, expect, test } from 'vitest';

import { maskCss } from '~/mask';

const interpolationInput = '.a-${name} { color: ${color}; width: 1${unit}; }';

describe('maskCss interpolations', () => {
  const result = maskCss(interpolationInput, { variables: true });

  test('preserves the input length', () => {
    expect(result).toHaveLength(interpolationInput.length);
  });

  test('removes interpolation markers', () => {
    expect(result).not.toContain('${');
  });

  test('keeps the CSS around the interpolation', () => {
    expect(result).toContain('.a-');
  });
});

describe('maskCss variables', () => {
  const input = 'color: $x; padding: @gap; $y: 1px;';
  const result = maskCss(input, { variables: true });

  test('masks the SCSS variable', () => {
    expect(result).not.toContain('$x');
  });

  test('masks the Less variable', () => {
    expect(result).not.toContain('@gap');
  });

  test('preserves the input length', () => {
    expect(result).toHaveLength(input.length);
  });
});

describe('maskCss context awareness', () => {
  const input = 'content: "$x"; /* @gap */ color: $x;';
  const result = maskCss(input, { variables: true });

  test('keeps variables inside strings', () => {
    expect(result).toContain('"$x"');
  });

  test('keeps variables inside comments', () => {
    expect(result).toContain('/* @gap */');
  });

  test('masks only the variable outside strings and comments', () => {
    expect(result).toBe('content: "$x"; /* @gap */ color:   ;');
  });
});
