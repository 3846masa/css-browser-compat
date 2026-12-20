import { describe, expect, test } from 'vitest';

import { lint } from '~/core';
import type { StyleSheetLike } from '~/core';
import { parseAst } from '~/test_utils';

const options = { browserslist: 'chrome 50' };

function featureIds(code: string): string[] {
  return lint(code, parseAst(code) as StyleSheetLike, options).map((diagnostic) => diagnostic.featureId);
}

describe('@supports guarded features', () => {
  test('does not repeat features named by the condition', () => {
    const ids = featureIds('@supports (display: grid) { #id { display: grid; } }');
    expect(ids).not.toContain('properties.display.grid');
  });

  test('keeps features that the condition does not name', () => {
    const ids = featureIds('@supports (display: grid) { #id { aspect-ratio: 1; } }');
    expect(ids).toContain('properties.aspect-ratio');
  });

  test('does not suppress a negated condition', () => {
    const ids = featureIds('@supports not (display: grid) { #id { display: grid; } }');
    expect(ids).toContain('properties.display.grid');
  });

  test('suppresses a doubly negated condition', () => {
    const ids = featureIds('@supports not (not (display: grid)) { #id { display: grid; } }');
    expect(ids).not.toContain('properties.display.grid');
  });

  test('suppresses only the operands without a negation', () => {
    const ids = featureIds(
      '@supports (display: grid) and (not (aspect-ratio: 1)) { #id { display: grid; aspect-ratio: 1; } }',
    );
    expect(ids).not.toContain('properties.display.grid');
    expect(ids).toContain('properties.aspect-ratio');
  });

  test('propagates through nested at-rules', () => {
    const ids = featureIds('@supports (display: grid) { @media screen { #id { display: grid; } } }');
    expect(ids).not.toContain('properties.display.grid');
  });

  test('does not repeat selector features named by the condition', () => {
    const ids = featureIds('@supports selector(:has(a)) { #id:has(a) { color: red; } }');
    expect(ids).not.toContain('selectors.has');
  });

  test('keeps selector features that the condition does not name', () => {
    const ids = featureIds('@supports selector(:has(a)) { #id:where(a) { color: red; } }');
    expect(ids).toContain('selectors.where');
  });

  test('nested @supports add their own guarded features', () => {
    const ids = featureIds(
      '@supports (display: grid) { @supports (aspect-ratio: 1) { #id { display: grid; aspect-ratio: 1; } } }',
    );
    expect(ids).not.toContain('properties.display.grid');
    expect(ids).not.toContain('properties.aspect-ratio');
  });
});
