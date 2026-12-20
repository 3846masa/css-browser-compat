import * as csstree from '@eslint/css-tree';

import { DocumentView } from '~/document';
import type { DocumentNode, Root, Rule } from '~/document';
import { assertAstNestingDepth } from '~/limits';
import { collectFeatures as collectSelectorFeatures } from '~/selectors/collect_features';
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
 * Walk an `@supports` condition, tracking whether each operand is negated.
 *
 * `not` negates the next operand, and parenthesised groups are nested
 * `Condition` nodes, so `not (not (x))` visits `x` as not negated.
 */
function walkCondition(
  node: csstree.CssNode,
  negated: boolean,
  visit: (node: csstree.CssNode, negated: boolean) => void,
): void {
  if (node.type === 'AtrulePrelude') {
    for (const child of node.children) {
      walkCondition(child, negated, visit);
    }
    return;
  }

  if (node.type === 'SupportsDeclaration') {
    walkCondition(node.declaration, negated, visit);
    return;
  }

  if (node.type !== 'Condition') {
    visit(node, negated);
    return;
  }

  let pendingNot = false;
  for (const child of node.children) {
    if (child.type === 'Identifier') {
      if (child.name.toLowerCase() === 'not') {
        pendingNot = !pendingNot;
      }
      continue;
    }
    walkCondition(child, negated !== pendingNot, visit);
    pendingNot = false;
  }
}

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

  const view = new DocumentView(node.source);
  const declarations: DocumentNode[] = [];
  const selectorFeatureIds: string[] = [];

  walkCondition(prelude, false, (child, negated) => {
    if (negated) {
      return;
    }
    if (child.type === 'Declaration') {
      const declaration = view.wrap(child);
      if (declaration != null) {
        declarations.push(declaration);
      }
      return;
    }
    if (child.type !== 'FeatureFunction') {
      return;
    }
    const text = csstree.generate(child).toLowerCase();
    if (!text.startsWith('selector(')) {
      return;
    }
    const argument = child.value;
    // Analyse the argument like a rule prelude so the selector features of
    // the condition are suppressed in the guarded block as well.
    const value = csstree.generate(argument);
    const loc = argument.loc ?? child.loc;
    const raw: csstree.Raw = { type: 'Raw', value, ...(loc == null ? {} : { loc }) };
    const rule: Rule = {
      cssNode: child as unknown as csstree.Rule,
      each: () => {},
      nodes: [],
      prelude: raw,
      selector: value,
      source: node.source,
      startOffset: raw.loc?.start.offset ?? 0,
      type: 'rule',
    };
    for (const feature of collectSelectorFeatures({ node: rule })) {
      selectorFeatureIds.push(feature.id);
    }
  });

  if (declarations.length === 0) {
    return selectorFeatureIds;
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

  const declarationFeatureIds = collectChildren({
    container: root,
    context,
    ignoreFeatures: new Set(),
  }).map((feature) => feature.id);

  return [...declarationFeatureIds, ...selectorFeatureIds];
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
