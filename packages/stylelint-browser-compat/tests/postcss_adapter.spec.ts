import * as csstree from '@eslint/css-tree';
import postcss from 'postcss';
import type { ChildNode } from 'postcss';
import { describe, expect, test } from 'vitest';
import { lint } from '~/core';

import type { AdaptPostCssOptions, PostCssRootLike } from '../src/postcss_adapter';
import { adaptPostCssRoot } from '../src/postcss_adapter';

function positionAt(code: string, offset: number): { column: number; line: number; offset: number } {
  const lines = code.slice(0, offset).split('\n');
  return { column: (lines.at(-1)?.length ?? 0) + 1, line: lines.length, offset };
}

const options = { allow: { partialImplementation: true }, browserslist: 'iOS >= 15' };

const rootFixture = (value: unknown): PostCssRootLike => value as PostCssRootLike;
const declarationFixture = (value: unknown): ChildNode => value as ChildNode;

function declaration(code: string, prop: string, value: string): ChildNode {
  const start = code.indexOf(prop);
  const valueStart = code.indexOf(value, start + prop.length);
  return declarationFixture({
    important: false,
    prop,
    raws: { between: code.slice(start + prop.length, valueStart) },
    source: {
      end: positionAt(
        code,
        code[valueStart + value.length] === ';' ? valueStart + value.length + 1 : valueStart + value.length,
      ),
      start: positionAt(code, start),
    },
    type: 'decl',
    value,
  });
}

function lintPostCss(
  code: string,
  root: PostCssRootLike,
  lintOptions: unknown = options,
  adaptOptions: AdaptPostCssOptions = {},
) {
  const adapted = adaptPostCssRoot(code, root, adaptOptions);
  return lint(adapted.code, adapted.ast, lintOptions, {
    suppressedFeatureIds: adapted.suppressedFeatureIds,
  }).map((diagnostic) => {
    const start = adapted.toOriginalPosition(diagnostic.start);
    const end = adapted.toOriginalPosition(diagnostic.end);
    if (start == null || end == null) {
      return diagnostic;
    }
    const startOffset = toOffset(code, start);
    return { ...diagnostic, end: Math.max(startOffset, toOffset(code, end)), start: startOffset };
  });
}

function toOffset(code: string, position: { column: number; line: number }): number {
  const lines = code.split('\n');
  let offset = 0;
  for (let index = 0; index < position.line - 1; index += 1) {
    offset += (lines[index]?.length ?? 0) + 1;
  }
  return offset + position.column - 1;
}

describe('PostCSS adapter', () => {
  test('reads rules and declarations from a PostCSS root', () => {
    const code = '.a {\n  text-wrap: balance;\n}\n';
    const root = rootFixture({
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
    });

    const diagnostics = lintPostCss(code, root);
    expect(diagnostics.map((diagnostic) => diagnostic.featureId)).toEqual([
      'properties.text-wrap',
      'properties.text-wrap.balance',
    ]);
    expect(diagnostics[0]).toMatchObject({
      end: code.indexOf('text-wrap') + 'text-wrap'.length,
      start: code.indexOf('text-wrap'),
    });
  });

  test('wraps declaration-only roots', () => {
    const code = 'styled.div`\n  text-wrap: balance;\n`;\n';
    const root = rootFixture({
      nodes: [
        {
          nodes: [declaration(code, 'text-wrap', 'balance')],
          raws: { isRuleLike: true, styledSyntaxIsComponent: true },
          type: 'root',
        },
      ],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    });

    expect(lintPostCss(code, root).map((diagnostic) => diagnostic.featureId)).toContain('properties.text-wrap');
  });

  test('masks interpolations while keeping positions', () => {
    const code = 'a { text-wrap: ${x} balance; }';
    const root = rootFixture({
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
    });

    const balance = lintPostCss(code, root).find(
      (diagnostic) => diagnostic.featureId === 'properties.text-wrap.balance',
    );
    expect(balance).toMatchObject({
      end: code.indexOf('balance') + 'balance'.length,
      start: code.indexOf('balance'),
    });
  });

  test('does not report & in a CSS-in-JS component root', () => {
    const code = '&:hover { color: red; }';
    const root = rootFixture({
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
    });

    // Styled syntax markers are enough to detect CSS-in-JS.
    expect(lintPostCss(code, root).map((diagnostic) => diagnostic.featureId)).not.toContain('selectors.nesting');

    const plainCode = 'a { &:hover { color: red; } }';
    expect(lintPostCss(plainCode, postcss.parse(plainCode)).map((diagnostic) => diagnostic.featureId)).toContain(
      'selectors.nesting',
    );
  });

  test('reads object notation from a PostCSS document', () => {
    const code = 'const A = styled.div({ textWrap: "balance" });\n';
    const root = rootFixture({
      nodes: [],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'document',
    });

    // A document is scanned for object notation even without `cssInJs`.
    const diagnostics = lintPostCss(code, root);
    expect(diagnostics[0]).toMatchObject({
      featureId: 'properties.text-wrap',
      start: code.indexOf('textWrap'),
    });
    expect(diagnostics[0]?.end).toBe(code.indexOf('textWrap') + 'textWrap'.length);
  });

  test('computes offsets from line and column when PostCSS omits them', () => {
    const code = 'a {\n  text-wrap: balance;\n}\n';
    const root = rootFixture({
      nodes: [
        {
          nodes: [
            {
              prop: 'text-wrap',
              raws: { between: ': ' },
              source: { end: { column: 21, line: 2 }, start: { column: 3, line: 2 } },
              type: 'decl',
              value: 'balance',
            },
          ],
          selector: 'a',
          source: { start: { column: 1, line: 1 } },
          type: 'rule',
        },
      ],
      source: { input: { css: code }, start: { column: 1, line: 1 } },
      type: 'root',
    });

    const diagnostics = lintPostCss(code, root);
    expect(diagnostics[0]).toMatchObject({
      end: code.indexOf('text-wrap') + 'text-wrap'.length,
      start: code.indexOf('text-wrap'),
    });
    expect(diagnostics.find((diagnostic) => diagnostic.featureId === 'properties.text-wrap.balance')?.start).toBe(
      code.indexOf('balance'),
    );
  });

  test('matches the CSSTree path for plain CSS', () => {
    const corpus = [
      '#id {\n  transform: rotate(45deg);\n}\n',
      'a { color: red; --x: 1px; width: var(--x); }\n',
      '@media (min-width: 600px) {\n  .x { text-wrap: balance; }\n}\n',
      '@supports (display: grid) {\n  a { display: grid; }\n}\n',
      '@keyframes spin {\n  from { transform: rotate(0deg); }\n  to { transform: rotate(360deg); }\n}\n',
      'a {\n  color: red !important;\n  &:hover { opacity: 0.5; }\n}\n',
      'a { background: url("x.png") no-repeat; }\n',
    ];
    const parityOptions = { browserslist: 'ie 8' };

    for (const code of corpus) {
      const ast = csstree.parse(code, { positions: true }) as never;

      expect(lintPostCss(code, postcss.parse(code, { from: 'test.css' }), parityOptions), code).toEqual(
        lint(code, ast, parityOptions),
      );
    }
  });

  test('inlines preprocessor control flow and skips directives', () => {
    const code = [
      '$color: red;',
      '@mixin rounded($r) { border-radius: $r; }',
      '@include rounded(4px);',
      '.card {',
      '  @if $x { text-wrap: balance; }',
      '}',
    ].join('\n');
    const root = postcss.parse(code, { from: 'test.scss' });

    const ids = lintPostCss(code, root, { browserslist: 'ie 8' }, { preprocessor: true }).map(
      (diagnostic) => diagnostic.featureId,
    );
    expect(ids).toContain('properties.text-wrap');
    // Declarations of an inlined mixin are still analysed.
    expect(ids).toContain('properties.border-radius');
    // @mixin is inlined as a preprocessor block, not reported as a CSS at-rule.
    expect(ids).not.toContain('at-rules.mixin');
  });

  test('still reports @mixin in plain CSS', () => {
    const code = '@mixin {}\n';
    const root = postcss.parse(code, { from: 'test.css' });

    expect(lintPostCss(code, root, { browserslist: 'ie 8' }).map((diagnostic) => diagnostic.featureId)).toContain(
      'at-rules.mixin',
    );
  });

  test('keeps literal interpolations analysable', () => {
    const code = "a { transform: ${'rotate(45deg)'}; }\n";
    const root = rootFixture({
      nodes: [
        {
          nodes: [declaration(code, 'transform', "${'rotate(45deg)'}")],
          selector: 'a',
          source: { start: positionAt(code, 0) },
          type: 'rule',
        },
      ],
      source: { input: { css: code }, start: positionAt(code, 0) },
      type: 'root',
    });

    expect(lintPostCss(code, root, { browserslist: 'ie 8' }).map((diagnostic) => diagnostic.featureId)).toContain(
      'types.transform-function.rotate',
    );
  });
});
