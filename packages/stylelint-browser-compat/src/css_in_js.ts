import { parse } from '@babel/parser';
import type { ArrayExpression, Expression, Node, ObjectExpression, TemplateLiteral } from '@babel/types';
import type MagicString from 'magic-string';

/**
 * CSS-in-JS / preprocessor text helpers.
 *
 * Everything here is offset preserving: masking replaces text with same-length
 * text so a generated CSS string can always be mapped back to the source.
 */

/** Index just after the string that starts at `index`. */
function skipString(source: string, index: number): number {
  const quote = source[index];
  let cursor = index + 1;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      cursor += 2;
      continue;
    }
    if (character === quote) {
      return cursor + 1;
    }
    if (character === '\n') {
      return cursor;
    }
    cursor += 1;
  }
  return cursor;
}

/** Index just after the template literal that starts at `index`. */
function skipTemplate(source: string, index: number): number {
  let cursor = index + 1;
  let depth = 0;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      cursor += 2;
    } else if (depth === 0) {
      if (character === '`') {
        return cursor + 1;
      }
      depth = character === '$' && source[cursor + 1] === '{' ? 1 : 0;
      cursor += depth === 1 ? 2 : 1;
    } else {
      if (character === '{') {
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
      } else if (character === '`') {
        cursor = skipTemplate(source, cursor);
        continue;
      } else if (character === '"' || character === "'") {
        cursor = skipString(source, cursor);
        continue;
      }
      cursor += 1;
    }
  }
  return cursor;
}

/** Index just after an interpolation (`${...}`, `#{...}`, `@{...}`). */
function skipInterpolation(source: string, index: number): number {
  let depth = 1;
  let cursor = index + 2;
  while (cursor < source.length && depth > 0) {
    const character = source[cursor];
    if (character === '\\') {
      cursor += 2;
      continue;
    }
    if (character === '"' || character === "'") {
      cursor = skipString(source, cursor);
      continue;
    }
    if (character === '`') {
      cursor = skipTemplate(source, cursor);
      continue;
    }
    if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
    }
    cursor += 1;
  }
  return cursor;
}

/** The CSS inside a literal interpolation, or null when it needs evaluation. */
function literalInterpolation(expression: string): string | null {
  const trimmed = expression.trim();
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if ((first === "'" || first === '"') && last === first) {
    return trimmed.slice(1, -1) || null;
  }
  if (first === '`' && last === '`' && !trimmed.slice(1, -1).includes('${')) {
    return trimmed.slice(1, -1) || null;
  }
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed) ? trimmed : null;
}

/** Write `placeholder` into a same-length gap, keeping line breaks. */
function fillPlaceholder(placeholder: string, length: number, original: string): string {
  const characters = Array.from({ length }, () => ' ');
  for (let index = 0; index < length; index += 1) {
    const character = original[index];
    if (character === '\n' || character === '\r') {
      characters[index] = character;
    }
  }
  let written = 0;
  for (let index = 0; index < length && written < placeholder.length; index += 1) {
    if (characters[index] === ' ') {
      characters[index] = placeholder[written] ?? ' ';
      written += 1;
    }
  }
  return characters.join('');
}

/**
 * Replace `${...}`, `#{...}` and `@{...}` with same-length text. Literal JS
 * interpolations keep their CSS content.
 */
export function maskInterpolations(text: string): string {
  if (!text.includes('{')) {
    return text;
  }
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const prefix = text[cursor];
    const isInterpolation =
      (prefix === '$' || prefix === '#' || prefix === '@') &&
      text[cursor + 1] === '{' &&
      (cursor === 0 || text[cursor - 1] !== '\\');
    if (!isInterpolation) {
      parts.push(text[cursor] as string);
      cursor += 1;
      continue;
    }
    const end = Math.min(skipInterpolation(text, cursor), text.length);
    const original = text.slice(cursor, end);
    const literal = prefix === '$' ? literalInterpolation(text.slice(cursor + 2, Math.max(cursor + 2, end - 1))) : null;
    parts.push(fillPlaceholder(literal ?? '', original.length, original));
    cursor = end;
  }
  return parts.join('');
}

/**
 * Also mask preprocessor variables (`$var`, `@var`), outside strings and
 * comments. Values and selectors around them stay analysable.
 */
export function maskPreprocessorSyntax(text: string): string {
  const source = maskInterpolations(text);
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      parts.push(source.slice(cursor, cursor + 2));
      cursor = Math.min(cursor + 2, source.length);
      continue;
    }
    if (character === '/' && source[cursor + 1] === '*') {
      const close = source.indexOf('*/', cursor + 2);
      const end = close < 0 ? source.length : close + 2;
      parts.push(source.slice(cursor, end));
      cursor = end;
      continue;
    }
    if (character === '/' && source[cursor + 1] === '/') {
      const newline = source.indexOf('\n', cursor + 2);
      const end = newline < 0 ? source.length : newline;
      parts.push(source.slice(cursor, end));
      cursor = end;
      continue;
    }
    if (character === '"' || character === "'") {
      const end = skipString(source, cursor);
      parts.push(source.slice(cursor, end));
      cursor = end;
      continue;
    }
    const variable =
      character === '$' || character === '@' ? /^[@$]\{?[A-Za-z_-][\w-]*\}?/.exec(source.slice(cursor)) : null;
    if (variable != null) {
      parts.push(fillPlaceholder('', variable[0].length, variable[0]));
      cursor += variable[0].length;
      continue;
    }
    parts.push(character as string);
    cursor += 1;
  }
  return parts.join('');
}

export type Range = { end: number; start: number };

const MAX_OBJECT_DEPTH = 256;

function isNode(value: unknown): value is Node {
  return value != null && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string';
}

function parseSource(code: string): Node | null {
  try {
    return parse(code, { errorRecovery: true, plugins: ['jsx', 'typescript'], sourceType: 'module' });
  } catch {
    return null;
  }
}

function walk(node: Node, parent: Node | null, visit: (node: Node, parent: Node | null) => void): void {
  visit(node, parent);
  const record = node as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'range' || key === 'errors') continue;
    if (Array.isArray(value)) {
      for (const child of value) {
        if (isNode(child)) walk(child, node, visit);
      }
    } else if (isNode(value)) {
      walk(value, node, visit);
    }
  }
}

function callName(expression: Node | null | undefined): string | null {
  if (expression == null) return null;
  const record = expression as unknown as { callee?: Node; expression?: Node; name?: string; object?: Node };
  switch (expression.type) {
    case 'CallExpression': {
      return callName(record.callee);
    }
    case 'Identifier': {
      return record.name ?? null;
    }
    case 'MemberExpression': {
      return callName(record.object);
    }
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSTypeAssertion': {
      return callName(record.expression);
    }
    default: {
      return null;
    }
  }
}

type KeyInfo = { end: number; start: number; text: string };

function keyInfo(key: Node): KeyInfo | null {
  const start = key.start ?? 0;
  const end = key.end ?? 0;
  switch (key.type) {
    case 'Identifier': {
      return { end, start, text: key.name };
    }
    case 'NumericLiteral': {
      return { end, start, text: String(key.value) };
    }
    case 'StringLiteral': {
      return { end: end - 1, start: start + 1, text: key.value };
    }
    case 'TemplateLiteral': {
      if (key.expressions.length > 0) return null;
      return { end: end - 1, start: start + 1, text: key.quasis[0]?.value.cooked ?? '' };
    }
    default: {
      return null;
    }
  }
}

function toCssProperty(key: string): string {
  if (key.startsWith('--')) return key;
  const kebab = key.replaceAll(/([A-Z])/g, '-$1').toLowerCase();
  return /^ms[A-Z]/.test(key) ? `-${kebab}` : kebab;
}

function isQuote(character: string | undefined): boolean {
  return character === '"' || character === "'" || character === '`';
}

function removeQuotes(magic: MagicString, source: string, key: KeyInfo): void {
  if (isQuote(source[key.start - 1])) magic.remove(key.start - 1, key.start);
  if (isQuote(source[key.end])) magic.remove(key.end, key.end + 1);
}

function removeCommaAfter(magic: MagicString, source: string, index: number): void {
  let cursor = index;
  while (cursor < source.length && /\s/.test(source[cursor] as string)) cursor += 1;
  if (source[cursor] === ',') magic.remove(cursor, cursor + 1);
}

function removeProperty(magic: MagicString, source: string, property: Node): void {
  removeCommaAfter(magic, source, property.end ?? 0);
  magic.remove(property.start ?? 0, property.end ?? 0);
}

function keepPropertyName(magic: MagicString, source: string, key: KeyInfo): void {
  if (/^[A-Z]/.test(key.text) || /^ms[A-Z]/.test(key.text)) magic.appendLeft(key.start, '-');
  for (let index = 1; index < key.text.length; index += 1) {
    if (/[A-Z]/.test(key.text[index] as string)) magic.appendLeft(key.start + index, '-');
  }
  removeQuotes(magic, source, key);
}

function maskTemplateExpressions(magic: MagicString, source: string, template: TemplateLiteral): void {
  for (const [index, expression] of template.expressions.entries()) {
    const quasi = template.quasis[index];
    const next = template.quasis[index + 1];
    if (quasi == null || next == null) continue;
    const start = quasi.end ?? 0;
    const end = next.start ?? start;
    const literal =
      expression.type === 'StringLiteral'
        ? expression.value
        : expression.type === 'NumericLiteral'
          ? String(expression.value)
          : expression.type === 'TemplateLiteral' && expression.expressions.length === 0
            ? (expression.quasis[0]?.value.cooked ?? null)
            : null;
    magic.overwrite(start, end, fillPlaceholder(literal ?? '', end - start, source.slice(start, end)));
  }
}

function emitValue(magic: MagicString, source: string, value: Expression): number {
  const start = value.start ?? 0;
  const end = value.end ?? start;
  if (value.type === 'StringLiteral') {
    magic.remove(start, start + 1);
    magic.remove(end - 1, end);
  } else if (value.type === 'TemplateLiteral') {
    maskTemplateExpressions(magic, source, value);
    magic.remove(start, start + 1);
    magic.remove(end - 1, end);
  }
  magic.appendLeft(end, ';');
  return end;
}

function emitArray(magic: MagicString, source: string, key: KeyInfo, array: ArrayExpression): void {
  const start = array.start ?? 0;
  const end = array.end ?? start;
  magic.remove(start, start + 1);
  magic.remove(end - 1, end);

  let emitted = 0;
  for (const element of array.elements) {
    if (element == null || element.type === 'SpreadElement') {
      if (element != null) {
        removeCommaAfter(magic, source, element.end ?? 0);
        magic.remove(element.start ?? 0, element.end ?? 0);
      }
      continue;
    }
    if (element.type !== 'StringLiteral' && element.type !== 'NumericLiteral' && element.type !== 'TemplateLiteral') {
      removeCommaAfter(magic, source, element.end ?? 0);
      magic.remove(element.start ?? 0, element.end ?? 0);
      continue;
    }
    if (emitted > 0) magic.appendLeft(element.start ?? 0, `${toCssProperty(key.text)}: `);
    emitted += 1;
    const elementEnd = emitValue(magic, source, element);
    removeCommaAfter(magic, source, elementEnd);
  }
}

function emitObject(magic: MagicString, source: string, object: ObjectExpression, topLevel: boolean, depth = 0): void {
  if (depth > MAX_OBJECT_DEPTH) {
    throw new RangeError(`The CSS-in-JS object is nested more than ${String(MAX_OBJECT_DEPTH)} levels deep.`);
  }
  if (topLevel) magic.appendLeft(object.start ?? 0, '*');

  for (const property of object.properties) {
    if (property.type !== 'ObjectProperty' || property.computed) {
      removeProperty(magic, source, property);
      continue;
    }
    const key = keyInfo(property.key);
    const value = property.value as Expression;
    if (key == null) {
      removeProperty(magic, source, property);
      continue;
    }

    if (value.type === 'ObjectExpression') {
      removeQuotes(magic, source, key);
      magic.remove(key.end + (isQuote(source[key.end]) ? 1 : 0), value.start ?? key.end);
      if (!key.text.startsWith('@') && /^[>+~]/.test(key.text.trim())) magic.appendLeft(key.start, '& ');
      emitObject(magic, source, value, false, depth + 1);
      removeCommaAfter(magic, source, value.end ?? 0);
      continue;
    }

    if (value.type === 'ArrayExpression') {
      keepPropertyName(magic, source, key);
      emitArray(magic, source, key, value);
      removeCommaAfter(magic, source, value.end ?? 0);
      continue;
    }

    if (value.type === 'StringLiteral' || value.type === 'NumericLiteral' || value.type === 'TemplateLiteral') {
      keepPropertyName(magic, source, key);
      const end = emitValue(magic, source, value);
      removeCommaAfter(magic, source, end);
      continue;
    }

    removeProperty(magic, source, property);
  }
}

/**
 * Turn CSS objects (`styled.div({...})`, `css({...})`) into CSS by editing the
 * source in place. Returns the call ranges that were converted, so the caller
 * keeps them when it removes the surrounding JavaScript.
 */
export function emitCssObjectEntries(source: string, ranges: Range[], magic: MagicString): Range[] {
  const ast = parseSource(source);
  if (ast == null) return [];

  const kept: Range[] = [];
  const processed: Range[] = [];
  const handle = (object: ObjectExpression, wrapperStart: number, wrapperEnd: number): void => {
    const start = object.start ?? 0;
    if (processed.some((range) => start >= range.start && start < range.end)) return;
    if (!ranges.some((range) => start >= range.start && start < range.end)) return;
    processed.push({ end: object.end ?? start, start });
    magic.remove(wrapperStart, start);
    magic.remove(object.end ?? 0, wrapperEnd);
    kept.push({ end: wrapperEnd, start: wrapperStart });
    emitObject(magic, source, object, true);
  };

  walk(ast, null, (node, parent) => {
    if (node.type === 'CallExpression') {
      const name = callName(node.callee);
      if (name !== 'styled' && name !== 'css') return;
      if (parent?.type === 'CallExpression' && parent.callee === node) return;
      const first = node.arguments[0];
      if (first?.type !== 'ObjectExpression') return;
      handle(first, node.start ?? 0, node.end ?? 0);
      return;
    }

    if (node.type === 'JSXAttribute') {
      const record = node as unknown as { name?: Node; value?: Node };
      const name = record.name;
      if (name?.type !== 'JSXIdentifier' || name.name !== 'css') return;
      const value = record.value;
      if (value?.type !== 'JSXExpressionContainer') return;
      const expression = (value as unknown as { expression?: Node }).expression;
      if (expression?.type !== 'ObjectExpression') return;
      handle(expression, node.start ?? 0, node.end ?? 0);
    }
  });

  return kept;
}
