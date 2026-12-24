import type * as csstree from '@eslint/css-tree';

import { createFragmentParser } from './fragment';
import type { PostcssRootLike } from './input';
import { readRoots, readSource } from './input';
import { createLocator } from './locator';
import { createNodeConverter, toCsstreeList } from './nodes';

export type ConvertOptions = {
  /**
   * `native` (default) keeps `&` as a nesting selector. `reference` treats it
   * as a CSS-in-JS/preprocessor parent reference instead.
   */
  nesting?: 'native' | 'reference';
  /** Subtract this offset from every location (used by the stylelint adapter). */
  origin?: number;
};

/**
 * Convert a PostCSS AST into a CSSTree stylesheet that
 * `@3846masa/css-browser-compat` can lint. Locations are absolute offsets in
 * the original document; declaration-only roots are supported.
 */
export function convert(root: PostcssRootLike, options: ConvertOptions = {}): csstree.StyleSheet {
  const code = readSource(root);
  const origin = options.origin ?? 0;
  const locator = createLocator(code, origin);
  const parseFragment = createFragmentParser({
    locator,
    nesting: options.nesting ?? 'native',
  });
  const convertNode = createNodeConverter({ code, locator, parseFragment });

  const children = readRoots(root).flatMap((rootNode) => rootNode.nodes.flatMap((node) => convertNode(node, 0)));

  return {
    children: toCsstreeList(children),
    loc: locator(0, code.length),
    type: 'StyleSheet',
  };
}
