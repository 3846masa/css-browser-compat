import type * as csstree from '@eslint/css-tree';
import { describe, expect, test } from 'vitest';

import { convertCode, findAll } from './helpers';

const code = '& .a { color: red; }';

describe('nesting selector semantics', () => {
  test('keeps & in native mode', () => {
    expect(findAll(convertCode(code, { nesting: 'native' }), 'NestingSelector')).toHaveLength(1);
  });

  test('drops & in reference mode', () => {
    expect(findAll(convertCode(code, { nesting: 'reference' }), 'NestingSelector')).toHaveLength(0);
  });

  test('turns & into a Raw token in reference mode', () => {
    const raws = findAll<csstree.Raw>(convertCode(code, { nesting: 'reference' }), 'Raw');
    expect(raws.map((node) => node.value)).toContain('&');
  });
});
