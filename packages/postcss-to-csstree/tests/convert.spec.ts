import type * as csstree from '@eslint/css-tree';
import { describe, expect, test } from 'vitest';

import { convertCode, findAll, findFirst, slice } from './helpers';

describe('rule and declaration conversion', () => {
  const code = '#id {\n  transform: rotate(45deg);\n}\n';
  const ast = convertCode(code);
  const rule = ast.children.first as csstree.Rule;
  const declaration = rule.block.children.first as csstree.Declaration;
  const value = declaration.value;

  test('returns a StyleSheet', () => {
    expect(ast.type).toBe('StyleSheet');
  });

  test('creates a Rule', () => {
    expect(rule.type).toBe('Rule');
  });

  test('parses the rule prelude as a SelectorList', () => {
    expect(rule.prelude.type).toBe('SelectorList');
  });

  test('slices the rule prelude to the original selector', () => {
    expect(slice(code, rule.prelude)).toBe('#id');
  });

  test('parses the id selector', () => {
    expect(findFirst<csstree.IdSelector>(rule.prelude, 'IdSelector')?.name).toBe('id');
  });

  test('creates a Declaration', () => {
    expect(declaration.type).toBe('Declaration');
  });

  test('keeps the property name', () => {
    expect(declaration.property).toBe('transform');
  });

  test('starts the declaration at the PostCSS source start', () => {
    expect(declaration.loc?.start.offset).toBe(code.indexOf('transform'));
  });

  test('ends the declaration before the semicolon', () => {
    expect(declaration.loc?.end.offset).toBe(code.indexOf(';'));
  });

  test('parses the declaration value', () => {
    expect(value.type).toBe('Value');
  });

  test('slices the value to the original text', () => {
    expect(slice(code, value)).toBe('rotate(45deg)');
  });

  test('parses a function in the value', () => {
    expect(findFirst<csstree.FunctionNode>(value, 'Function')?.name).toBe('rotate');
  });

  test('slices the function', () => {
    expect(slice(code, findFirst<csstree.FunctionNode>(value, 'Function'))).toBe('rotate(45deg)');
  });

  test('parses the dimension value', () => {
    expect(findFirst<csstree.Dimension>(value, 'Dimension')?.value).toBe('45');
  });

  test('parses the dimension unit', () => {
    expect(findFirst<csstree.Dimension>(value, 'Dimension')?.unit).toBe('deg');
  });

  test('slices the dimension', () => {
    expect(slice(code, findFirst<csstree.Dimension>(value, 'Dimension'))).toBe('45deg');
  });
});

describe('functional pseudo-class conversion', () => {
  const code = '.x:has(> p) { color: red; }';
  const rule = convertCode(code).children.first as csstree.Rule;
  const pseudo = findFirst<csstree.PseudoClassSelector>(rule.prelude, 'PseudoClassSelector');

  test('parses :has as a pseudo-class', () => {
    expect(pseudo?.name).toBe('has');
  });

  test('slices :has including its argument', () => {
    expect(slice(code, pseudo)).toBe(':has(> p)');
  });

  test('parses the type selector inside :has', () => {
    expect(findFirst<csstree.TypeSelector>(pseudo as csstree.CssNode, 'TypeSelector')?.name).toBe('p');
  });
});

describe('at-rule conversion', () => {
  const code = '@media screen and (min-width: 100px) {\n  a { color: red; }\n}\n';
  const atrule = convertCode(code).children.first as csstree.Atrule;

  test('keeps the at-rule name', () => {
    expect(atrule.name).toBe('media');
  });

  test('parses the at-rule prelude', () => {
    expect(atrule.prelude?.type).toBe('AtrulePrelude');
  });

  test('slices the at-rule prelude', () => {
    expect(slice(code, atrule.prelude)).toBe('screen and (min-width: 100px)');
  });

  test('parses a media query list', () => {
    const queryList = (atrule.prelude as csstree.AtrulePrelude).children.first as { type: string };
    expect(queryList.type).toBe('MediaQueryList');
  });
});

describe('keyframe conversion', () => {
  const code = '@keyframes fade { 0% { opacity: 0 } from { opacity: 1 } }';
  const atrule = convertCode(code).children.first as csstree.Atrule;
  const rules = findAll<csstree.Rule>(atrule, 'Rule');

  test('keeps the keyframes at-rule', () => {
    expect(atrule.name).toBe('keyframes');
  });

  test('converts both keyframe rules', () => {
    expect(rules).toHaveLength(2);
  });

  test('parses keyframe selectors as SelectorList', () => {
    expect(rules[0]?.prelude.type).toBe('SelectorList');
  });

  test('finds a Percentage keyframe selector', () => {
    expect(findAll(rules[0]?.prelude as csstree.CssNode, 'Percentage')).toHaveLength(1);
  });

  test('parses from as a type selector', () => {
    expect(findFirst<csstree.TypeSelector>(rules[1]?.prelude as csstree.CssNode, 'TypeSelector')?.name).toBe('from');
  });
});

describe('document structure', () => {
  test('keeps declaration order around nested rules', () => {
    const rule = convertCode('a { color: red; .b { width: 1px } height: 2px }').children.first as csstree.Rule;
    expect(rule.block.children.toArray().map((node) => node.type)).toEqual(['Declaration', 'Rule', 'Declaration']);
  });

  test('accepts declarations at the root', () => {
    const ast = convertCode('  color: red;\n  text-wrap: balance;\n');
    expect(ast.children.toArray().map((node) => node.type)).toEqual(['Declaration', 'Declaration']);
  });

  test('keeps a root declaration property', () => {
    const ast = convertCode('  color: red;\n  text-wrap: balance;\n');
    expect((ast.children.toArray()[0] as csstree.Declaration).property).toBe('color');
  });

  test('keeps a second root declaration property', () => {
    const ast = convertCode('  color: red;\n  text-wrap: balance;\n');
    expect((ast.children.toArray()[1] as csstree.Declaration).property).toBe('text-wrap');
  });

  test('slices a root declaration', () => {
    const code = '  color: red;\n  text-wrap: balance;\n';
    const ast = convertCode(code);
    expect(slice(code, ast.children.toArray()[1] as csstree.Declaration)).toBe('text-wrap: balance');
  });
});
