import * as csstree from '@eslint/css-tree';
import postcss from 'postcss';

import type { ConvertOptions } from '~/convert';
import { convert } from '~/convert';

export function convertCode(code: string, options: ConvertOptions = {}): csstree.StyleSheet {
  return convert(postcss.parse(code), options);
}

// The generic keeps call sites readable: findAll<Dimension>(...) instead of casts.
export function findAll<T extends csstree.CssNode>(ast: csstree.CssNode, type: string): T[] {
  const nodes: T[] = [];
  csstree.walk(ast, (node) => {
    if (node.type === type) {
      nodes.push(node as T);
    }
  });
  return nodes;
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function findFirst<T extends csstree.CssNode>(ast: csstree.CssNode, type: string): T | undefined {
  return findAll<T>(ast, type)[0];
}

export function slice(
  code: string,
  node: { loc?: null | { end: { offset: number }; start: { offset: number } } } | null | undefined,
): string {
  if (node?.loc == null) {
    return '';
  }
  return code.slice(node.loc.start.offset, node.loc.end.offset);
}
