import * as csstree from '@eslint/css-tree';

import type { Locator } from './locator';
import { maskCss } from './mask';

export type FragmentKind = { atrule: string; type: 'atrulePrelude' } | { type: 'selector' } | { type: 'value' };

export type FragmentParser = (text: string, start: number, kind: FragmentKind) => csstree.CssNode;

export type FragmentParserOptions = {
  locator: Locator;
  nesting: 'native' | 'reference';
};

/**
 * Create the stage that turns a piece of CSS text into a CSSTree fragment
 * placed at its original source offset.
 */
export function createFragmentParser(options: FragmentParserOptions): FragmentParser {
  return (text, start, kind) => parseFragment(text, start, kind, options);
}

function parseFragment(
  text: string,
  start: number,
  kind: FragmentKind,
  options: FragmentParserOptions,
): csstree.CssNode {
  const { locator, nesting } = options;
  const masked = maskCss(text, { variables: true });

  try {
    const fragment = csstree.parse(masked, { ...getParseOptions(kind), positions: true });
    placeFragment(fragment, start, text.length, locator);

    // In CSS-in-JS and preprocessors `&` is a parent reference, not native nesting.
    if (kind.type === 'selector' && nesting === 'reference') {
      replaceNestingSelectors(fragment);
    }

    return fragment;
  } catch {
    return createRawNode(masked, start, locator);
  }
}

function getParseOptions(kind: FragmentKind): csstree.ParseOptions {
  switch (kind.type) {
    case 'atrulePrelude': {
      return { atrule: kind.atrule, context: 'atrulePrelude' };
    }
    case 'selector': {
      return { context: 'selectorList' };
    }
    case 'value': {
      return { context: 'value' };
    }
  }
}

function placeFragment(fragment: csstree.CssNode, start: number, length: number, locator: Locator): void {
  csstree.walk(fragment, (node) => {
    if (node.loc != null) {
      node.loc = locator(node.loc.start.offset + start, node.loc.end.offset + start);
    }
  });
  // Cover the whole fragment, including whitespace the parser skipped.
  fragment.loc = locator(start, start + length);
}

function replaceNestingSelectors(fragment: csstree.CssNode): void {
  csstree.walk(fragment, (node) => {
    if (node.type !== 'Selector') {
      return;
    }
    node.children.fromArray(node.children.toArray().map(toNonNestingChild));
  });
}

function toNonNestingChild(child: csstree.CssNode): csstree.CssNode {
  if (child.type !== 'NestingSelector') {
    return child;
  }
  return { loc: child.loc, type: 'Raw', value: '&' } as csstree.Raw;
}

function createRawNode(text: string, start: number, locator: Locator): csstree.Raw {
  return { loc: locator(start, start + text.length), type: 'Raw', value: text };
}
