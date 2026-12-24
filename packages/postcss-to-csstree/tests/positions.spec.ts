import type * as csstree from '@eslint/css-tree';
import postcss from 'postcss';
import type { Declaration, Rule } from 'postcss';
import { describe, expect, test } from 'vitest';

import { convert } from '~/convert';

const code = 'a {\r\n  color: red;\r\n}\r\n';
const root = postcss.parse(code);
const ast = convert(root);
const rule = ast.children.first as csstree.Rule;
const declaration = rule.block.children.first as csstree.Declaration;
const postcssDeclaration = (root.nodes[0] as Rule | undefined)?.nodes[0] as Declaration | undefined;

describe('location mapping', () => {
  test('starts the rule at line 1 column 1', () => {
    expect(rule.loc?.start).toMatchObject({ column: 1, line: 1, offset: 0 });
  });

  test('starts the declaration at the PostCSS position', () => {
    expect(declaration.loc?.start).toMatchObject({
      column: postcssDeclaration?.source?.start?.column ?? 0,
      line: 2,
      offset: code.indexOf('color'),
    });
  });

  test('ends the declaration at the end of the value', () => {
    expect(declaration.loc?.end).toMatchObject({ line: 2, offset: code.indexOf('red') + 3 });
  });
});
