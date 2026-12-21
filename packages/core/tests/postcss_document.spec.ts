import { describe, expect, test } from 'vitest';

import { lint } from '~/core';
import type { PostCssNodeLike, PostCssRootLike } from '~/postcss_document';

function positionAt(code: string, offset: number): { column: number; line: number; offset: number } {
  const lines = code.slice(0, offset).split('\n');
  return { column: (lines.at(-1)?.length ?? 0) + 1, line: lines.length, offset };
}

const options = { allow: { partialImplementation: true }, browserslist: 'iOS >= 15' };

function declaration(code: string, prop: string, value: string): PostCssNodeLike {
  const start = code.indexOf(prop);
  const valueStart = code.indexOf(value, start + prop.length);
  return {
    important: false,
    prop,
    raws: { between: code.slice(start + prop.length, valueStart) },
    source: { end: positionAt(code, valueStart + value.length), start: positionAt(code, start) },
    type: 'decl',
    value,
  };
}

describe('lint with a PostCSS AST', () => {
  test('reads rules and declarations from a PostCSS root', () => {
    const code = '.a {\n  text-wrap: balance;\n}\n';
    const root: PostCssRootLike = {
      nodes: [
        {
          nodes: [declaration(code, 'text-wrap', 'balance')],
          selector: '.a',
          source: { start: positionAt(code, 0) },
          type: 'rule',
        },
      ],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    };

    const diagnostics = lint(code, root, options);
    expect(diagnostics.map((diagnostic) => diagnostic.featureId)).toEqual([
      'properties.text-wrap',
      'properties.text-wrap.balance',
    ]);
    expect(diagnostics[0]).toMatchObject({
      end: code.indexOf('text-wrap') + 'text-wrap'.length,
      start: code.indexOf('text-wrap'),
    });
  });

  test('flattens nested roots and keeps declaration-only roots', () => {
    const code = 'styled.div`\n  text-wrap: balance;\n`;\n';
    const root: PostCssRootLike = {
      nodes: [
        {
          nodes: [declaration(code, 'text-wrap', 'balance')],
          raws: { isRuleLike: true, styledSyntaxIsComponent: true },
          type: 'root',
        },
      ],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    };

    expect(lint(code, root, options).map((diagnostic) => diagnostic.featureId)).toContain('properties.text-wrap');
  });

  test('masks interpolations while keeping positions', () => {
    const code = 'a { text-wrap: ${x} balance; }';
    const root: PostCssRootLike = {
      nodes: [
        {
          nodes: [declaration(code, 'text-wrap', '${x} balance')],
          selector: 'a',
          source: { start: positionAt(code, 0) },
          type: 'rule',
        },
      ],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    };

    const balance = lint(code, root, options).find(
      (diagnostic) => diagnostic.featureId === 'properties.text-wrap.balance',
    );
    expect(balance).toMatchObject({
      end: code.indexOf('balance') + 'balance'.length,
      start: code.indexOf('balance'),
    });
  });

  test('does not report & in a CSS-in-JS component root', () => {
    const code = '&:hover { color: red; }';
    const root: PostCssRootLike = {
      nodes: [
        {
          nodes: [],
          raws: { isRuleLike: true },
          selector: '&:hover',
          source: { start: positionAt(code, 0) },
          type: 'rule',
        },
      ],
      raws: { isRuleLike: true, styledSyntaxIsComponent: true },
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    };

    // Styled syntax markers are enough to detect CSS-in-JS.
    expect(lint(code, root, options).map((diagnostic) => diagnostic.featureId)).not.toContain('selectors.nesting');

    const plainRoot: PostCssRootLike = {
      ...root,
      nodes: [{ ...(root.nodes?.[0] as PostCssNodeLike), raws: {} }],
      raws: {},
    };
    expect(lint(code, plainRoot, options).map((diagnostic) => diagnostic.featureId)).toContain('selectors.nesting');
  });

  test('reads object notation from a PostCSS document', () => {
    const code = 'const A = styled.div({ textWrap: "balance" });\n';
    const root: PostCssRootLike = {
      nodes: [],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'document',
    };

    // A document is scanned for object notation even without `cssInJs`.
    const diagnostics = lint(code, root, options);
    expect(diagnostics[0]).toMatchObject({
      featureId: 'properties.text-wrap',
      start: code.indexOf('textWrap'),
    });
    expect(diagnostics[0]?.end).toBe(code.indexOf('textWrap') + 'textWrap'.length);
  });

  test('rejects an unknown AST shape', () => {
    expect(() => lint('a {}', { type: 'weird' } as never, options)).toThrow(/positions/);
  });
});
