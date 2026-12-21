import { setBounded } from '~/cache_utils';
import { maskInterpolations } from '~/css_in_js/mask_interpolations';
import { debug } from '~/debug';
import { assertNestingDepth } from '~/limits';

/**
 * Source-level description of a CSS-in-JS object literal. It intentionally
 * contains no document nodes: the adapter that owns the source text turns
 * these entries into its own node view.
 */
export type CssObjectAtRule = {
  children: CssObjectEntry[];
  name: string;
  params: string;
  paramsEnd: number;
  paramsStart: number;
  start: number;
  type: 'atrule';
};

export type CssObjectDeclaration = {
  keyEnd: number;
  keyStart: number;
  prop: string;
  type: 'decl';
  value: string;
  valueEnd: number;
  valueStart: number;
};

export type CssObjectRule = {
  children: CssObjectEntry[];
  selector: string;
  selectorEnd: number;
  selectorStart: number;
  type: 'rule';
};

export type CssObjectEntry = CssObjectAtRule | CssObjectDeclaration | CssObjectRule;

const OBJECT_CALL = /\b(?:styled|css)\b/g;

function isSpace(character: string | undefined): boolean {
  return character === ' ' || character === '\t' || character === '\n' || character === '\r' || character === '\f';
}

function skipSpaces(source: string, index: number): number {
  let cursor = index;
  while (cursor < source.length && isSpace(source[cursor])) {
    cursor += 1;
  }
  return cursor;
}

function skipString(source: string, index: number): number {
  const quote = source[index] as string;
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

function skipTemplate(source: string, index: number): number {
  let cursor = index + 1;
  let expressionDepth = 0;

  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '\\') {
      cursor += 2;
      continue;
    }
    if (expressionDepth === 0) {
      if (character === '`') {
        return cursor + 1;
      }
      if (character === '$' && source[cursor + 1] === '{') {
        expressionDepth = 1;
        cursor += 2;
        continue;
      }
      cursor += 1;
      continue;
    }

    if (character === '{') {
      expressionDepth += 1;
    } else if (character === '}') {
      expressionDepth -= 1;
    } else if (character === '`') {
      cursor = skipTemplate(source, cursor);
      continue;
    } else if (character === '"' || character === "'") {
      cursor = skipString(source, cursor);
      continue;
    }
    cursor += 1;
  }

  return cursor;
}

/**
 * Blank out strings, template literal contents and comments while keeping
 * every offset and all structural characters of the code itself. The result
 * can be scanned for braces/parentheses/commas without being confused by
 * JavaScript text.
 */
export function maskNonCode(source: string): string {
  const characters = source.split('');
  const blank = (from: number, to: number): void => {
    for (let index = Math.max(0, from); index < Math.min(to, characters.length); index += 1) {
      const character = characters[index];
      if (character !== '\n' && character !== '\r') {
        characters[index] = ' ';
      }
    }
  };

  let cursor = 0;
  while (cursor < source.length) {
    const character = source[cursor];
    if (character === '/' && source[cursor + 1] === '/') {
      const start = cursor;
      while (cursor < source.length && source[cursor] !== '\n') {
        cursor += 1;
      }
      blank(start, cursor);
      continue;
    }
    if (character === '/' && source[cursor + 1] === '*') {
      const start = cursor;
      const close = source.indexOf('*/', cursor + 2);
      cursor = close === -1 ? source.length : close + 2;
      blank(start, cursor);
      continue;
    }
    if (character === '"' || character === "'") {
      const start = cursor;
      cursor = skipString(source, cursor);
      blank(start + 1, cursor - 1);
      continue;
    }
    if (character === '`') {
      const start = cursor;
      cursor = skipTemplate(source, cursor);
      blank(start + 1, cursor - 1);
      continue;
    }
    cursor += 1;
  }

  return characters.join('');
}

function findBalanced(masked: string, openIndex: number): number | null {
  const open = masked[openIndex];
  if (open !== '{' && open !== '(' && open !== '[' && open !== '<') {
    return null;
  }
  const close = open === '{' ? '}' : open === '(' ? ')' : open === '[' ? ']' : '>';

  let depth = 0;
  for (let index = openIndex; index < masked.length; index += 1) {
    const character = masked[index];
    if (character === open) {
      depth += 1;
    } else if (character === close) {
      // `=>` inside a generic type argument is not a closing angle bracket.
      if (open === '<' && masked[index - 1] === '=') {
        continue;
      }
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return null;
}

function readIdentifier(masked: string, index: number): number {
  let cursor = index;
  while (cursor < masked.length && /[\w$]/.test(masked[cursor] as string)) {
    cursor += 1;
  }
  return cursor;
}

/**
 * From a `styled`/`css` identifier, find the `{` of the style object passed
 * to it. Returns null when the call has no object argument.
 */
function findObjectLiteralStart(masked: string, index: number, kind: 'css' | 'styled'): number | null {
  let cursor = index;
  let lastMember: string | undefined;

  for (;;) {
    cursor = skipSpaces(masked, cursor);
    const character = masked[cursor];

    if (character === '<') {
      const close = findBalanced(masked, cursor);
      if (close == null) {
        return null;
      }
      cursor = close + 1;
      continue;
    }

    if (kind === 'styled' && character === '.') {
      const memberStart = cursor + 1;
      cursor = readIdentifier(masked, memberStart);
      lastMember = masked.slice(memberStart, cursor);
      continue;
    }

    if (character === '(') {
      const close = findBalanced(masked, cursor);
      if (close == null) {
        return null;
      }
      const argumentStart = skipSpaces(masked, cursor + 1);
      if (masked[argumentStart] === '{' && lastMember !== 'attrs' && lastMember !== 'withConfig') {
        return argumentStart;
      }
      lastMember = '';
      cursor = close + 1;
      continue;
    }

    if (kind === 'css' && character === '=') {
      // JSX: `css={{ ... }}` wraps the object literal in an expression
      // container, while `css={value}` has no object of its own.
      cursor = skipSpaces(masked, cursor + 1);
      if (masked[cursor] !== '{') {
        return null;
      }
      const inner = skipSpaces(masked, cursor + 1);
      return masked[inner] === '{' ? inner : cursor;
    }

    return null;
  }
}

function splitTopLevel(masked: string, start: number, end: number): Array<{ end: number; start: number }> {
  const segments: Array<{ end: number; start: number }> = [];
  let depth = 0;
  let segmentStart = start;
  for (let index = start; index < end; index += 1) {
    const character = masked[index];
    if (character === '{' || character === '[' || character === '(') {
      depth += 1;
    } else if (character === '}' || character === ']' || character === ')') {
      depth -= 1;
    } else if (character === ',' && depth === 0) {
      segments.push({ end: index, start: segmentStart });
      segmentStart = index + 1;
    }
  }
  segments.push({ end, start: segmentStart });
  return segments;
}

function trimRange(masked: string, start: number, end: number): { end: number; start: number } {
  let from = start;
  let to = end;
  while (from < to && isSpace(masked[from])) {
    from += 1;
  }
  while (to > from && isSpace(masked[to - 1])) {
    to -= 1;
  }
  return { end: to, start: from };
}

function findTopLevelColon(masked: string, start: number, end: number): number | null {
  let depth = 0;
  for (let index = start; index < end; index += 1) {
    const character = masked[index];
    if (character === '{' || character === '[' || character === '(') {
      depth += 1;
    } else if (character === '}' || character === ']' || character === ')') {
      depth -= 1;
    } else if (character === ':' && depth === 0) {
      return index;
    }
  }
  return null;
}

type ParsedKey = { end: number; start: number; text: string };

function parseKey(code: string, start: number, end: number): ParsedKey | null {
  const first = code[start];
  if (first == null) {
    return null;
  }

  if (code.startsWith('...', start) || first === '[') {
    // Spread and computed keys cannot be resolved statically.
    return null;
  }

  if (first === '"' || first === "'") {
    const close = skipString(code, start);
    if (close > end + 1) {
      return null;
    }
    return { end: close - 1, start: start + 1, text: code.slice(start + 1, close - 1) };
  }

  if (first === '`') {
    const close = skipTemplate(code, start);
    const text = maskInterpolations(code.slice(start + 1, close - 1));
    return { end: close - 1, start: start + 1, text };
  }

  const text = code.slice(start, end).trim();
  if (!/^[A-Za-z_$-][\w$-]*$/.test(text) && !/^\d+%?$/.test(text)) {
    return null;
  }
  return { end: start + text.length, start, text };
}

type ParsedValue = { end: number; start: number; text: string };

function parseScalar(code: string, start: number, end: number): ParsedValue | null {
  const first = code[start];
  if (first == null) {
    return null;
  }

  if (first === '"' || first === "'") {
    const close = skipString(code, start);
    if (close > end + 1 || skipSpaces(code, close) < end) {
      return null;
    }
    return { end: close - 1, start: start + 1, text: code.slice(start + 1, close - 1) };
  }

  if (first === '`') {
    const close = skipTemplate(code, start);
    if (skipSpaces(code, close) < end) {
      return null;
    }
    return {
      end: close - 1,
      start: start + 1,
      text: maskInterpolations(code.slice(start + 1, close - 1)),
    };
  }

  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(code.slice(start, end));
  if (number == null || skipSpaces(code, start + number[0].length) < end) {
    return null;
  }
  return { end: start + number[0].length, start, text: number[0] };
}

function toCssProperty(key: string): string {
  if (key.startsWith('--')) {
    return key;
  }
  const lowerCamel = key.replaceAll(/([A-Z])/g, '-$1').toLowerCase();
  return /^ms[A-Z]/.test(key) ? `-${lowerCamel}` : lowerCamel;
}

function isAtRuleKey(key: string): boolean {
  return key.startsWith('@');
}

function parseObjectEntries(
  code: string,
  masked: string,
  open: number,
  close: number,
  depth: number,
): CssObjectEntry[] {
  assertNestingDepth(depth, 'CSS-in-JS object');
  const entries: CssObjectEntry[] = [];

  for (const segment of splitTopLevel(masked, open + 1, close)) {
    const range = trimRange(masked, segment.start, segment.end);
    if (range.start >= range.end) {
      continue;
    }
    const colon = findTopLevelColon(masked, range.start, range.end);
    if (colon == null) {
      // Shorthand or spread entry; not statically resolvable.
      continue;
    }

    const keyRange = trimRange(masked, range.start, colon);
    const valueRange = trimRange(masked, colon + 1, range.end);
    if (keyRange.start >= keyRange.end || valueRange.start >= valueRange.end) {
      continue;
    }

    const key = parseKey(code, keyRange.start, keyRange.end);
    if (key == null) {
      debug('skipping CSS-in-JS object key at offset %d', keyRange.start);
      continue;
    }

    appendEntry({ code, depth, entries, key, masked, valueEnd: valueRange.end, valueStart: valueRange.start });
  }

  return entries;
}

function appendEntry({
  code,
  depth,
  entries,
  key,
  masked,
  valueEnd,
  valueStart,
}: {
  code: string;
  depth: number;
  entries: CssObjectEntry[];
  key: ParsedKey;
  masked: string;
  valueEnd: number;
  valueStart: number;
}): void {
  const first = code[valueStart];

  if (first === '{') {
    const close = findBalanced(masked, valueStart);
    if (close == null || close > valueEnd) {
      return;
    }
    const children = parseObjectEntries(code, masked, valueStart, close, depth + 1);
    if (isAtRuleKey(key.text)) {
      const name = /^[\w-]+/.exec(key.text.slice(1))?.[0] ?? '';
      if (name === '') {
        return;
      }
      const rawParams = key.text.slice(name.length + 1);
      const leading = rawParams.length - rawParams.trimStart().length;
      const params = rawParams.trim();
      entries.push({
        children,
        name: name.toLowerCase(),
        params,
        paramsEnd: key.end,
        paramsStart: key.start + 1 + name.length + leading,
        start: key.start,
        type: 'atrule',
      });
    } else {
      entries.push({
        children,
        selector: key.text,
        selectorEnd: key.end,
        selectorStart: key.start,
        type: 'rule',
      });
    }
    return;
  }

  if (first === '[') {
    const close = findBalanced(masked, valueStart);
    if (close == null) {
      return;
    }
    for (const element of splitTopLevel(masked, valueStart + 1, close)) {
      const range = trimRange(masked, element.start, element.end);
      if (range.start >= range.end) {
        continue;
      }
      const value = parseScalar(code, range.start, range.end);
      if (value == null) {
        debug('skipping non-literal CSS-in-JS value at offset %d', range.start);
        continue;
      }
      entries.push({
        keyEnd: key.end,
        keyStart: key.start,
        prop: toCssProperty(key.text),
        type: 'decl',
        value: value.text,
        valueEnd: value.end,
        valueStart: value.start,
      });
    }
    return;
  }

  const value = parseScalar(code, valueStart, valueEnd);
  if (value == null) {
    debug('skipping non-literal CSS-in-JS value at offset %d', valueStart);
    return;
  }

  entries.push({
    keyEnd: key.end,
    keyStart: key.start,
    prop: toCssProperty(key.text),
    type: 'decl',
    value: value.text,
    valueEnd: value.end,
    valueStart: value.start,
  });
}

const extractionCache = new Map<string, CssObjectEntry[]>();
const MAX_CACHE_ENTRIES = 10;

/**
 * Find CSS objects passed to `styled.*` and `css()` calls and describe their
 * declarations and nested rules. Only literal values are kept; anything that
 * needs JavaScript evaluation is skipped and logged at debug level.
 *
 * The stylelint adapter calls this once per embedded style root with the same
 * full source text, so results are cached by source.
 */
export function extractCssObjectEntries(code: string): CssObjectEntry[] {
  const cached = extractionCache.get(code);
  if (cached != null) {
    return cached;
  }

  const masked = maskNonCode(code);
  const entries: CssObjectEntry[] = [];
  let coveredUntil = 0;

  OBJECT_CALL.lastIndex = 0;
  for (const match of masked.matchAll(OBJECT_CALL)) {
    const index = match.index;
    if (index < coveredUntil) {
      continue;
    }
    if (index > 0 && /[.$]/.test(code[index - 1] as string)) {
      continue;
    }

    const kind = match[0] === 'styled' ? 'styled' : 'css';
    const open = findObjectLiteralStart(masked, index + match[0].length, kind);
    if (open == null) {
      continue;
    }
    const close = findBalanced(masked, open);
    if (close == null) {
      continue;
    }
    coveredUntil = close + 1;
    for (const entry of parseObjectEntries(code, masked, open, close, 0)) {
      entries.push(entry);
    }
  }

  setBounded(extractionCache, code, entries, MAX_CACHE_ENTRIES);
  return entries;
}
