/**
 * Small, offset-preserving scanners shared by the CSS-in-JS helpers.
 *
 * They deliberately do not try to be a JavaScript parser: they only need to
 * know where strings, template literals and interpolation expressions end so
 * that structural characters inside them are ignored.
 */

export function isSpace(character: string | undefined): boolean {
  return character === ' ' || character === '\t' || character === '\n' || character === '\r' || character === '\f';
}

/** Return the index just after the string that starts at `index`. */
export function skipString(source: string, index: number): number {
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

/** Return the index just after the template literal that starts at `index`. */
export function skipTemplate(source: string, index: number): number {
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
 * Return the index just after an interpolation (`${...}`, `#{...}` or
 * `@{...}`) whose prefix starts at `index`.
 */
export function skipInterpolation(source: string, index: number): number {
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
