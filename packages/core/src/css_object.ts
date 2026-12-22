import * as csstree from '@eslint/css-tree';

import { lint } from '~/core';
import type { LintContext, StyleSheetLike } from '~/core';
import type { Diagnostic } from '~/types';

/**
 * A CSS-in-JS style object.
 *
 * Values are used as written: numbers are not converted to `px`, because the
 * core package does not know the unit rules of the library that consumes the
 * object. Write units explicitly (`width: '10px'`).
 */
export type CssObjectValue =
  CssObject | boolean | null | number | string | undefined | readonly (null | number | string | undefined)[];

export type CssObject = { readonly [key: string]: CssObjectValue };

export type CssObjectLintResult = {
  /** The generated stylesheet that the diagnostics point into. */
  code: string;
  diagnostics: Diagnostic[];
};

function toKebabCase(key: string): string {
  if (key.startsWith('--')) {
    return key;
  }
  const prefixed = /^ms[A-Z]/.test(key) ? `-${key}` : key;
  return prefixed.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

function serializeEntries(object: CssObject, depth: number, lines: string[]): void {
  const indent = '  '.repeat(depth);
  for (const [key, value] of Object.entries(object)) {
    if (value == null || typeof value === 'boolean') {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        if (item == null) {
          continue;
        }
        lines.push(`${indent}${toKebabCase(key)}: ${String(item)};`);
      }
      continue;
    }

    if (typeof value === 'object') {
      lines.push(`${indent}${key} {`);
      // Arrays are handled above; this is a nested style object.
      serializeEntries(value as CssObject, depth + 1, lines);
      lines.push(`${indent}}`);
      continue;
    }

    lines.push(`${indent}${toKebabCase(key)}: ${String(value)};`);
  }
}

/**
 * Objects describe the body of a rule. They are wrapped in a synthetic `a`
 * rule when they contain declarations (or a top-level `&` selector); an object
 * that only contains at-rules or plain selectors is already a stylesheet.
 */
function needsWrapper(object: CssObject): boolean {
  for (const [key, value] of Object.entries(object)) {
    if (value == null || typeof value === 'boolean') {
      continue;
    }
    if (Array.isArray(value) || typeof value !== 'object') {
      return true;
    }
    if (key.trimStart().startsWith('&')) {
      return true;
    }
  }
  return false;
}

/**
 * Serialize a CSS-in-JS style object to a stylesheet.
 *
 * Nested object keys are emitted as nested rules (`&:hover`, `.child`,
 * `@media ...`). Arrays become repeated declarations (fallbacks).
 */
export function stringifyCssObject(object: CssObject): string {
  const wrapped = needsWrapper(object);
  const lines: string[] = wrapped ? ['a {'] : [];
  serializeEntries(object, wrapped ? 1 : 0, lines);
  if (wrapped) {
    lines.push('}');
  }
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
}

/**
 * Lint a CSS-in-JS style object.
 *
 * The diagnostics are offsets into the returned `code`, because an object has
 * no source text of its own.
 */
export function lintCssObject(object: CssObject, rawOptions?: unknown, context?: LintContext): CssObjectLintResult {
  const code = stringifyCssObject(object);
  const ast = csstree.parse(code, {
    onParseError: () => {},
    positions: true,
  }) as StyleSheetLike;

  return { code, diagnostics: lint(code, ast, rawOptions, context) };
}
