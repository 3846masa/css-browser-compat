import type * as csstree from '@eslint/css-tree';
import postcss from 'postcss';
import type { Root, Syntax } from 'postcss';
import html from 'postcss-html';
import less from 'postcss-less';
import * as scss from 'postcss-scss';
import styled from 'postcss-styled-syntax';
import sugarss from 'sugarss';
import { describe, expect, test } from 'vitest';

import { findAll, findFirst, slice } from './helpers';

import type { ConvertOptions } from '~/convert';
import { convert } from '~/convert';

function parse(code: string, syntax: Syntax, from: string): Root {
  return postcss().process(code, { from, syntax }).sync().root as Root;
}

const scssSyntax: Syntax = { parse: scss.parse, stringify: scss.stringify };

function convertSyntax(code: string, syntax: Syntax, from: string, options: ConvertOptions = {}): csstree.StyleSheet {
  return convert(parse(code, syntax, from), options);
}

describe('postcss-styled-syntax', () => {
  const code = [
    'const A = styled.div`',
    '  text-wrap: balance;',
    '`;',
    'const B = styled.div`',
    '  color: red;',
    '  .x:has(> p) { color: red; }',
    '  &:hover { color: blue; }',
    '`;',
  ].join('\n');
  const root = parse(code, styled, 'component.js');
  const ast = convert(root, { nesting: 'reference' });
  const declarations = findAll<csstree.Declaration>(ast, 'Declaration');

  test('flattens the document roots into one stylesheet', () => {
    expect(ast.type).toBe('StyleSheet');
  });

  test('keeps declaration properties in source order', () => {
    expect(declarations.map((node) => node.property)).toEqual(['text-wrap', 'color', 'color', 'color']);
  });

  test('places the first declaration at its absolute source position', () => {
    expect(declarations[0]?.loc?.start).toMatchObject({
      column: 3,
      line: 2,
      offset: code.indexOf('text-wrap'),
    });
  });

  test('slices the first declaration from the document', () => {
    expect(slice(code, declarations[0])).toBe('text-wrap: balance');
  });

  test('parses :has as a pseudo-class', () => {
    expect(findFirst<csstree.PseudoClassSelector>(ast, 'PseudoClassSelector')?.name).toBe('has');
  });

  test('slices :has including its argument', () => {
    expect(slice(code, findFirst<csstree.PseudoClassSelector>(ast, 'PseudoClassSelector'))).toBe(':has(> p)');
  });

  test('does not keep & as a nesting selector', () => {
    expect(findAll(ast, 'NestingSelector')).toHaveLength(0);
  });
});

describe('postcss-scss', () => {
  const code = [
    '$x: 1px;',
    '@mixin m { color: red; }',
    '.a {',
    '  color: $x;',
    '  &:hover { width: $x; }',
    '}',
    '@include m;',
  ].join('\n');
  const ast = convertSyntax(code, scssSyntax, 'style.scss', { nesting: 'reference' });

  test('keeps only CSS declarations', () => {
    expect(findAll<csstree.Declaration>(ast, 'Declaration').map((node) => node.property)).toEqual(['color', 'width']);
  });

  test('drops & as a nesting selector', () => {
    expect(findAll(ast, 'NestingSelector')).toHaveLength(0);
  });

  test('drops preprocessor at-rules', () => {
    expect(findAll<csstree.Atrule>(ast, 'Atrule')).toHaveLength(0);
  });
});

describe('postcss-less', () => {
  const code = ['.a {', '  @x: 1px;', '  color: @x;', '  &:hover { width: @x; }', '}'].join('\n');
  const ast = convertSyntax(code, less, 'style.less', { nesting: 'reference' });

  test('keeps only CSS declarations', () => {
    expect(findAll<csstree.Declaration>(ast, 'Declaration').map((node) => node.property)).toEqual(['color', 'width']);
  });

  test('drops variable at-rules', () => {
    expect(findAll<csstree.Atrule>(ast, 'Atrule')).toHaveLength(0);
  });
});

describe('sugarss', () => {
  const code = ['.a', '  color: red', '  .b', '    width: 1px', ''].join('\n');
  const ast = convert(parse(code, sugarss, 'style.sss'));
  const rules = findAll<csstree.Rule>(ast, 'Rule');

  test('slices the outer rule prelude', () => {
    expect(slice(code, rules[0]?.prelude as csstree.Rule['prelude'])).toBe('.a');
  });

  test('extends the outer rule location past its nested declaration', () => {
    expect(rules[0]?.loc?.end.offset).toBeGreaterThan(code.indexOf('width: 1px'));
  });

  test('slices the nested rule prelude', () => {
    expect(slice(code, rules[1]?.prelude as csstree.Rule['prelude'])).toBe('.b');
  });

  test('keeps declaration properties', () => {
    expect(findAll<csstree.Declaration>(ast, 'Declaration').map((node) => node.property)).toEqual(['color', 'width']);
  });
});

describe.each([
  ['Vue', 'component.vue', '<template><div /></template>\n<style>\n.a { color: red; .b { width: 1px } }\n</style>\n'],
  ['Svelte', 'component.svelte', '<script>let x = 1;</script>\n<style>\n.a { color: red; }\n</style>\n'],
])('postcss-html (%s)', (name, from, code) => {
  const ast = convert(parse(code, { parse: html.parse, stringify: html.stringify }, from), {
    nesting: 'native',
  });
  const rules = findAll<csstree.Rule>(ast, 'Rule');
  const declarations = findAll<csstree.Declaration>(ast, 'Declaration');

  test(`${name} converts a style block rule`, () => {
    expect(rules.length).toBeGreaterThan(0);
  });

  test(`${name} slices the first rule prelude`, () => {
    expect(slice(code, rules[0]?.prelude as csstree.Rule['prelude'])).toBe('.a');
  });

  test(`${name} slices the first declaration`, () => {
    expect(slice(code, declarations[0])).toBe('color: red');
  });

  test(`${name} reports the declaration on line 3`, () => {
    expect(declarations[0]?.loc?.start.line).toBe(3);
  });
});
