const INTERPOLATION_PREFIXES = new Set(['#', '$', '@']);

/**
 * Replace interpolation expressions (`${...}`, `#{...}`, `@{...}`) with
 * spaces of the same length. Offsets in the result still map 1:1 onto the
 * original text, so a parser can analyse the CSS around an interpolation
 * without positions drifting.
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

    let depth = 1;
    let end = cursor + 2;
    while (end < text.length && depth > 0) {
      const character = text[end];
      if (character === '\\') {
        end += 2;
        continue;
      }
      if (character === '{') {
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
      }
      end += 1;
    }

    parts.push(text.slice(cursor, end).replaceAll(/[^\n\r]/g, ' '));
    cursor = end;
  }

  return parts.join('');
}
