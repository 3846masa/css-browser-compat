import postcss from 'postcss';
import { describe, expect, test } from 'vitest';

import { convert } from '~/convert';

describe('performance', () => {
  test('converts 1000 rules', () => {
    const code = Array.from({ length: 1000 }, (_, index) => {
      return `.rule-${String(index)}:has(> .child) {\n  text-wrap: balance;\n  width: ${String(index)}px;\n}`;
    }).join('\n');
    const root = postcss.parse(code);

    const start = performance.now();
    const ast = convert(root);
    const elapsed = performance.now() - start;

    expect(ast.children.size).toBe(1000);
    // Generous bound: this is a regression guard, not a benchmark.
    expect(elapsed).toBeLessThan(5000);
    console.log(`converted 1000 rules in ${elapsed.toFixed(1)} ms`);
  });
});
