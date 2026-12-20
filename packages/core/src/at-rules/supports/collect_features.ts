import * as csstree from '@eslint/css-tree';

import { DocumentView } from '~/document';
import type { DocumentNode, Root } from '~/document';
import { assertAstNestingDepth } from '~/limits';
import type { CollectChildren, CollectContext, Feature } from '~/types';

type Params = {
  node: import('~/document').AtRule;
};

const SUPPORTED_FUNCTIONS = [
  { id: `at-rules.supports.font-format`, name: `font-format` },
  { id: `at-rules.supports.font-tech`, name: `font-tech` },
  { id: `at-rules.supports.selector`, name: `selector` },
] as const;

/**
 * Feature ids of the declarations in an `@supports` condition.
 *
 * The guarded block is analysed with these ids ignored, so it does not repeat
 * what the condition already tests. Declarations under a `not` are skipped:
 * the block runs when those features are not supported.
 */
export function collectGuardedFeatureIds({
  collectChildren,
  context,
  node,
}: {
  collectChildren: CollectChildren;
  context: CollectContext | undefined;
  node: import('~/document').AtRule;
}): string[] {
  const { prelude } = node;
  if (prelude == null) {
    return [];
  }

  assertAstNestingDepth(prelude, 'CSS at-rule prelude');

  // A negated condition guards the opposite case, so nothing is suppressed.
  // This is conservative for mixed conditions such as `(a) and (not (b))`.
  const state = { negated: false };
  csstree.walk(prelude, (child) => {
    if (child.type === 'Identifier' && child.name.toLowerCase() === 'not') {
      state.negated = true;
    }
  });
  if (state.negated) {
    return [];
  }

  const view = new DocumentView(node.source);
  const declarations: DocumentNode[] = [];

  csstree.walk(prelude, (child) => {
    if (child.type !== 'Declaration') {
      return;
    }
    const declaration = view.wrap(child);
    if (declaration != null) {
      declarations.push(declaration);
    }
  });

  if (declarations.length === 0) {
    return [];
  }

  const root: Root = {
    each: (callback) => {
      for (const [index, declaration] of declarations.entries()) {
        if (callback(declaration, index) === false) {
          return;
        }
      }
    },
    nodes: declarations,
    startOffset: 0,
    type: 'root',
  };

  return collectChildren({ container: root, context, ignoreFeatures: new Set() }).map((feature) => feature.id);
}

export function collectFeatures({ node }: Params): Feature[] {
  const features: Feature[] = [];
  const prelude = node.prelude;

  if (prelude == null) {
    return features;
  }

  assertAstNestingDepth(prelude, 'CSS at-rule prelude');
  csstree.walk(prelude, (child) => {
    // Only the innermost construct for the function: AtrulePrelude and
    // Condition generate the same text as their children.
    if (child.loc == null || child.type !== 'FeatureFunction') {
      return;
    }

    const text = csstree.generate(child).toLowerCase();

    for (const { id, name } of SUPPORTED_FUNCTIONS) {
      if (!text.startsWith(`${name}(`)) {
        continue;
      }

      features.push({
        endIndex: child.loc.end.offset - node.startOffset,
        id,
        index: child.loc.start.offset - node.startOffset,
        name: `"${name}()" function in @supports`,
        node,
      });
    }
  });

  return features;
}
