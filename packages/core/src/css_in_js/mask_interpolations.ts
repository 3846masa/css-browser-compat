import { skipInterpolation, skipString } from '~/css_in_js/scanner';

const INTERPOLATION_PREFIXES = new Set(['#', '$', '@']);

/**
 * Return the CSS inside a literal interpolation (`${'red'}`, ``${`1px`}``,
 * `${8}`), or null when the expression needs JavaScript evaluation.
 */
function literalInterpolation(expression: string): string | null {
  const trimmed = expression.trim();
  if (trimmed === '') {
    return null;
  }

  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if ((first === "'" || first === '"') && last === first) {
    const content = trimmed.slice(1, -1);
    return content === '' ? null : content;
  }
  if (first === '`' && last === '`' && !trimmed.slice(1, -1).includes('${')) {
    const content = trimmed.slice(1, -1);
    return content === '' ? null : content;
  }
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Write `placeholder` into a same-length gap, keeping line breaks so that
 * line/column information of the original text stays valid.
 */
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
 * Replace interpolation expressions (`${...}`, `#{...}`, `@{...}`) with
 * same-length text. Offsets in the result still map 1:1 onto the original, so
 * a parser can analyse the CSS around an interpolation without positions
 * drifting.
 *
 * Literal JS interpolations keep their content so that the CSS inside
 * `${'rotate(45deg)'}` is still checked.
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
      prefix != null &&
      INTERPOLATION_PREFIXES.has(prefix) &&
      text[cursor + 1] === '{' &&
      (cursor === 0 || text[cursor - 1] !== '\\');

    if (!isInterpolation) {
      parts.push(text[cursor] as string);
      cursor += 1;
      continue;
    }

    const end = Math.min(skipInterpolation(text, cursor), text.length);
    const original = text.slice(cursor, end);
    const expression = text.slice(cursor + 2, Math.max(cursor + 2, end - 1));
    const literal = prefix === '$' ? literalInterpolation(expression) : null;
    parts.push(fillPlaceholder(literal ?? '', original.length, original));
    cursor = end;
  }

  return parts.join('');
}

/**
 * Mask preprocessor variables (`$var`, `@var`) in addition to interpolations,
 * without touching strings or comments. Values and selectors around the
 * variables stay analysable and positions are preserved.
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
    if (character === '$' || character === '@') {
      const match = /^[@$]\{?[A-Za-z_-][\w-]*\}?/.exec(source.slice(cursor));
      if (match != null) {
        const original = match[0];
        parts.push(fillPlaceholder('', original.length, original));
        cursor += original.length;
        continue;
      }
    }

    parts.push(character as string);
    cursor += 1;
  }

  return parts.join('');
}
