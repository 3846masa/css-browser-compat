import * as csstree from '@eslint/css-tree';
import type { AtRule, ChildNode, Declaration, Rule } from 'postcss';

import type { FragmentParser } from './fragment';
import type { Locator } from './locator';
import { maskCss } from './mask';

export type NodeConverter = (node: ChildNode, depth: number) => csstree.CssNode[];

export type NodeConverterOptions = {
  code: string;
  locator: Locator;
  parseFragment: FragmentParser;
};

type ConversionContext = NodeConverterOptions;

const MAX_DEPTH = 256;

const SKIPPED_AT_RULES = new Set([
  'apply',
  'content',
  'debug',
  'error',
  'extend',
  'forward',
  'function',
  'include',
  'mixin',
  'return',
  'use',
  'warn',
]);

/** Build the stage that maps one PostCSS node to zero or more CSSTree nodes. */
export function createNodeConverter(options: NodeConverterOptions): NodeConverter {
  return (node, depth) => convertNode(node, depth, options);
}

function convertNode(node: ChildNode, depth: number, context: ConversionContext): csstree.CssNode[] {
  if (depth > MAX_DEPTH) {
    return [];
  }

  const start = node.source?.start?.offset;
  if (start == null || node.type === 'comment') {
    return [];
  }

  switch (node.type) {
    case 'atrule': {
      return convertAtRule(node, start, depth, context);
    }
    case 'decl': {
      return convertDeclaration(node, start, context);
    }
    case 'rule': {
      return convertRule(node, start, depth, context);
    }
    default: {
      return [];
    }
  }
}

function convertChildren(
  container: { nodes?: ChildNode[] | undefined },
  depth: number,
  context: ConversionContext,
): csstree.List<csstree.CssNode> {
  const children = (container.nodes ?? []).flatMap((child) => convertNode(child, depth + 1, context));
  return toCsstreeList(children);
}

function convertDeclaration(node: Declaration, start: number, context: ConversionContext): csstree.Declaration[] {
  if (node.prop.startsWith('$')) {
    return [];
  }

  const position = readDeclarationPosition(node, start, context.code);
  return [
    {
      important: node.important === true,
      loc: context.locator(position.start, position.end),
      property: maskCss(node.prop),
      type: 'Declaration',
      value: context.parseFragment(position.valueText, position.valueStart, { type: 'value' }) as
        csstree.Raw | csstree.Value,
    },
  ];
}

function convertRule(node: Rule, start: number, depth: number, context: ConversionContext): csstree.Rule[] {
  const selector = node.raws.selector?.raw ?? node.selector;
  const children = convertChildren(node, depth, context);
  const end = Math.max(node.source?.end?.offset ?? 0, start + selector.length, lastChildEnd(children));

  return [
    {
      block: createBlock(children, start + selector.length, end, context.locator),
      loc: context.locator(start, end),
      prelude: context.parseFragment(selector, start, { type: 'selector' }) as csstree.Raw | csstree.SelectorList,
      type: 'Rule',
    },
  ];
}

function convertAtRule(node: AtRule, start: number, depth: number, context: ConversionContext): csstree.Atrule[] {
  if (isSkippedAtRule(node)) {
    return [];
  }

  const params = readAtRuleParams(node);
  const preludeStart = readAtRulePreludeStart(node, start);
  const children = node.nodes == null ? null : convertChildren(node, depth, context);
  const end = Math.max(
    node.source?.end?.offset ?? 0,
    preludeStart + params.length,
    children == null ? 0 : lastChildEnd(children),
  );

  return [
    {
      block: children == null ? null : createBlock(children, preludeStart, end, context.locator),
      loc: context.locator(start, end),
      name: maskCss(node.name),
      prelude: parseAtRulePrelude(params, preludeStart, node.name, context),
      type: 'Atrule',
    },
  ];
}

type DeclarationPosition = {
  end: number;
  start: number;
  valueStart: number;
  valueText: string;
};

function readDeclarationPosition(node: Declaration, start: number, code: string): DeclarationPosition {
  const between = node.raws.between ?? ':';
  const valueText = node.raws.value?.raw ?? node.value;
  const valueStart = start + node.prop.length + between.length;
  const sourceEnd = node.source?.end?.offset ?? valueStart + valueText.length;
  const end = sourceEnd - (code[sourceEnd - 1] === ';' ? 1 : 0);

  return { end: Math.max(valueStart, end), start, valueStart, valueText };
}

function createBlock(
  children: csstree.List<csstree.CssNode>,
  start: number,
  end: number,
  locator: Locator,
): csstree.Block {
  return { children, loc: locator(start, end), type: 'Block' };
}

function parseAtRulePrelude(
  params: string,
  start: number,
  name: string,
  context: ConversionContext,
): csstree.AtrulePrelude | csstree.Raw | null {
  if (params.length === 0) {
    return null;
  }
  return context.parseFragment(params, start, {
    atrule: name.toLowerCase(),
    type: 'atrulePrelude',
  }) as csstree.AtrulePrelude | csstree.Raw;
}

function readAtRuleParams(node: AtRule): string {
  return node.raws.params?.raw ?? node.params;
}

function readAtRulePreludeStart(node: AtRule, start: number): number {
  const afterName = node.raws.afterName ?? '';
  return start + 1 + node.name.length + afterName.length;
}

function isSkippedAtRule(node: AtRule): boolean {
  return SKIPPED_AT_RULES.has(node.name.toLowerCase()) || isLessVariableAtRule(node);
}

/** Less variables are at-rules without a block: `@name: value`. */
function isLessVariableAtRule(node: AtRule): boolean {
  return node.nodes == null && (node.raws.afterName ?? '').trimStart().startsWith(':');
}

function lastChildEnd(children: csstree.List<csstree.CssNode>): number {
  return children.toArray().reduce((end, child) => Math.max(end, child.loc?.end.offset ?? 0), 0);
}

export function toCsstreeList(nodes: csstree.CssNode[]): csstree.List<csstree.CssNode> {
  return new csstree.List<csstree.CssNode>().fromArray(nodes);
}
