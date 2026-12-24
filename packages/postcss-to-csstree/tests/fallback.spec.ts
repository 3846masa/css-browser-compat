import type * as csstree from '@eslint/css-tree';
import { describe, expect, test } from 'vitest';

import { convertCode, findAll } from './helpers';

describe('selector fallback', () => {
  const ast = convertCode('%placeholder { color: red; }');
  const rule = ast.children.first as csstree.Rule;

  test('falls back to Raw for an unparsable selector', () => {
    expect(rule.prelude.type).toBe('Raw');
  });

  test('keeps declarations after a selector fallback', () => {
    expect(findAll<csstree.Declaration>(ast, 'Declaration')[0]?.property).toBe('color');
  });
});
