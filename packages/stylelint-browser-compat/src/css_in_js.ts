/**
 * CSS-in-JS / preprocessor text helpers.
 *
 * Everything here is offset preserving: masking replaces text with same-length
 * text so a generated CSS string can always be mapped back to the source.
 */

function isSpace(character: string | undefined): boolean {
  return character === ' ' || character === '\t' || character === '\n' || character === '\r' || character === '\f';
}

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

/**
 * Blank strings, template contents and comments while keeping offsets and all
 * structural characters of the code itself.
 */
function maskNonCode(source: string): string {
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
      while (cursor < source.length && source[cursor] !== '\n') cursor += 1;
      blank(start, cursor);
    } else if (character === '/' && source[cursor + 1] === '*') {
      const start = cursor;
      const close = source.indexOf('*/', cursor + 2);
      cursor = close === -1 ? source.length : close + 2;
      blank(start, cursor);
    } else if (character === '"' || character === "'") {
      const start = cursor;
      cursor = skipString(source, cursor);
      blank(start + 1, cursor - 1);
    } else if (character === '`') {
      const start = cursor;
      cursor = skipTemplate(source, cursor);
      blank(start + 1, cursor - 1);
    } else {
      cursor += 1;
    }
  }
  return characters.join('');
}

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
    } else if (character === close && !(open === '<' && masked[index - 1] === '=')) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return null;
}

function skipSpaces(source: string, index: number): number {
  let cursor = index;
  while (cursor < source.length && isSpace(source[cursor])) cursor += 1;
  return cursor;
}

function readIdentifier(masked: string, index: number): number {
  let cursor = index;
  while (cursor < masked.length && /[\w$]/.test(masked[cursor] as string)) cursor += 1;
  return cursor;
}

/** Find the `{` of the style object passed to a `styled`/`css` call. */
function findObjectStart(masked: string, index: number, kind: 'css' | 'styled'): number | null {
  let cursor = index;
  let member = '';
  for (;;) {
    cursor = skipSpaces(masked, cursor);
    const character = masked[cursor];
    if (character === '<') {
      const close = findBalanced(masked, cursor);
      if (close == null) return null;
      cursor = close + 1;
      continue;
    }
    if (kind === 'styled' && character === '.') {
      const start = cursor + 1;
      cursor = readIdentifier(masked, start);
      member = masked.slice(start, cursor);
      continue;
    }
    if (character === '(') {
      const close = findBalanced(masked, cursor);
      if (close == null) return null;
      const argument = skipSpaces(masked, cursor + 1);
      if (masked[argument] === '{' && member !== 'attrs' && member !== 'withConfig') return argument;
      member = '';
      cursor = close + 1;
      continue;
    }
    if (kind === 'css' && character === '=') {
      cursor = skipSpaces(masked, cursor + 1);
      if (masked[cursor] !== '{') return null;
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
    if (character === '{' || character === '[' || character === '(') depth += 1;
    else if (character === '}' || character === ']' || character === ')') depth -= 1;
    else if (character === ',' && depth === 0) {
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
  while (from < to && isSpace(masked[from])) from += 1;
  while (to > from && isSpace(masked[to - 1])) to -= 1;
  return { end: to, start: from };
}

function findTopLevelColon(masked: string, start: number, end: number): number | null {
  let depth = 0;
  for (let index = start; index < end; index += 1) {
    const character = masked[index];
    if (character === '{' || character === '[' || character === '(') depth += 1;
    else if (character === '}' || character === ']' || character === ')') depth -= 1;
    else if (character === ':' && depth === 0) return index;
  }
  return null;
}

type ParsedKey = { end: number; start: number; text: string };
type ParsedValue = { end: number; start: number; text: string };

function parseKey(code: string, start: number, end: number): ParsedKey | null {
  const first = code[start];
  if (first == null || code.startsWith('...', start) || first === '[') return null;
  if (first === '"' || first === "'") {
    const close = skipString(code, start);
    return close > end + 1 ? null : { end: close - 1, start: start + 1, text: code.slice(start + 1, close - 1) };
  }
  if (first === '`') {
    const close = skipTemplate(code, start);
    return { end: close - 1, start: start + 1, text: maskInterpolations(code.slice(start + 1, close - 1)) };
  }
  const text = code.slice(start, end).trim();
  if (!/^[A-Za-z_$-][\w$-]*$/.test(text) && !/^\d+%?$/.test(text)) return null;
  return { end: start + text.length, start, text };
}

function parseScalar(code: string, start: number, end: number): ParsedValue | null {
  const first = code[start];
  if (first == null) return null;
  if (first === '"' || first === "'") {
    const close = skipString(code, start);
    if (close > end + 1 || skipSpaces(code, close) < end) return null;
    return { end: close - 1, start: start + 1, text: code.slice(start + 1, close - 1) };
  }
  if (first === '`') {
    const close = skipTemplate(code, start);
    if (skipSpaces(code, close) < end) return null;
    return { end: close - 1, start: start + 1, text: maskInterpolations(code.slice(start + 1, close - 1)) };
  }
  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(code.slice(start, end));
  if (number == null || skipSpaces(code, start + number[0].length) < end) return null;
  return { end: start + number[0].length, start, text: number[0] };
}

function toCssProperty(key: string): string {
  if (key.startsWith('--')) return key;
  const kebab = key.replaceAll(/([A-Z])/g, '-$1').toLowerCase();
  return /^ms[A-Z]/.test(key) ? `-${kebab}` : kebab;
}

function parseObject(code: string, masked: string, open: number, close: number): CssObjectEntry[] {
  const entries: CssObjectEntry[] = [];
  for (const segment of splitTopLevel(masked, open + 1, close)) {
    const range = trimRange(masked, segment.start, segment.end);
    const colon = range.start < range.end ? findTopLevelColon(masked, range.start, range.end) : null;
    if (colon == null) continue;
    const keyRange = trimRange(masked, range.start, colon);
    const valueRange = trimRange(masked, colon + 1, range.end);
    if (keyRange.start >= keyRange.end || valueRange.start >= valueRange.end) continue;
    const key = parseKey(code, keyRange.start, keyRange.end);
    if (key != null)
      appendEntry({ code, entries, key, masked, valueEnd: valueRange.end, valueStart: valueRange.start });
  }
  return entries;
}

function appendEntry({
  code,
  entries,
  key,
  masked,
  valueEnd,
  valueStart,
}: {
  code: string;
  entries: CssObjectEntry[];
  key: ParsedKey;
  masked: string;
  valueEnd: number;
  valueStart: number;
}): void {
  const first = code[valueStart];
  if (first === '{') {
    const close = findBalanced(masked, valueStart);
    if (close == null || close > valueEnd) return;
    const children = parseObject(code, masked, valueStart, close);
    if (key.text.startsWith('@')) {
      const name = /^[\w-]+/.exec(key.text.slice(1))?.[0] ?? '';
      if (name === '') return;
      const rawParams = key.text.slice(name.length + 1);
      const leading = rawParams.length - rawParams.trimStart().length;
      entries.push({
        children,
        name: name.toLowerCase(),
        params: rawParams.trim(),
        paramsEnd: key.end,
        paramsStart: key.start + 1 + name.length + leading,
        start: key.start,
        type: 'atrule',
      });
    } else {
      entries.push({ children, selector: key.text, selectorEnd: key.end, selectorStart: key.start, type: 'rule' });
    }
    return;
  }
  if (first === '[') {
    const close = findBalanced(masked, valueStart);
    if (close == null) return;
    for (const element of splitTopLevel(masked, valueStart + 1, close)) {
      const range = trimRange(masked, element.start, element.end);
      const value = range.start < range.end ? parseScalar(code, range.start, range.end) : null;
      if (value != null) pushDeclaration(entries, key, value);
    }
    return;
  }
  const value = parseScalar(code, valueStart, valueEnd);
  if (value != null) pushDeclaration(entries, key, value);
}

function pushDeclaration(entries: CssObjectEntry[], key: ParsedKey, value: ParsedValue): void {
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

/** CSS objects passed to `styled.*` / `css()` calls, with their source ranges. */
export function extractCssObjectEntries(code: string): CssObjectEntry[] {
  const cached = extractionCache.get(code);
  if (cached != null) return cached;

  const masked = maskNonCode(code);
  const entries: CssObjectEntry[] = [];
  let coveredUntil = 0;
  for (const match of masked.matchAll(/\b(?:styled|css)\b/g)) {
    const index = match.index;
    if (index < coveredUntil || (index > 0 && /[.$]/.test(code[index - 1] as string))) continue;
    const open = findObjectStart(masked, index + match[0].length, match[0] === 'styled' ? 'styled' : 'css');
    if (open == null) continue;
    const close = findBalanced(masked, open);
    if (close == null) continue;
    coveredUntil = close + 1;
    entries.push(...parseObject(code, masked, open, close));
  }

  if (extractionCache.size >= 10) {
    const oldest = extractionCache.keys().next();
    if (!oldest.done) extractionCache.delete(oldest.value);
  }
  extractionCache.set(code, entries);
  return entries;
}
