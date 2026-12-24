export type MaskOptions = {
  /** Also mask preprocessor variables (`$name`, `@name`) and `@{...}`. */
  variables?: boolean;
};

const isIdentifier = (char: string | undefined): boolean => char != null && /[\w-]/.test(char);

/**
 * Replace interpolations and (optionally) preprocessor variables with spaces
 * of the same length. Every offset in the result points at the same place in
 * the original source.
 */
export function maskCss(input: string, options: MaskOptions = {}): string {
  const characters = input.split('');

  for (let index = 0; index < input.length; index += 1) {
    const skipped = skipStringOrComment(input, index);
    if (skipped != null) {
      index = skipped;
      continue;
    }

    const interpolationEnd = readInterpolationEnd(input, index, options);
    if (interpolationEnd != null) {
      blankOut(characters, index, interpolationEnd);
      index = interpolationEnd - 1;
      continue;
    }

    const variableEnd = readVariableEnd(input, index, options);
    if (variableEnd != null) {
      blankOut(characters, index, variableEnd);
      index = variableEnd - 1;
    }
  }

  return characters.join('');
}

/** Return the last index of a string/comment starting at `index`, or null. */
function skipStringOrComment(input: string, index: number): number | null {
  if (input[index] === '/' && input[index + 1] === '*') {
    const end = input.indexOf('*/', index + 2);
    return end === -1 ? input.length - 1 : end + 1;
  }
  if (input[index] === '"' || input[index] === "'") {
    return skipString(input, index);
  }
  return null;
}

function skipString(input: string, start: number): number {
  const quote = input[start];
  for (let index = start + 1; index < input.length; index += 1) {
    if (input[index] === '\\') {
      index += 1;
    } else if (input[index] === quote) {
      return index;
    }
  }
  return input.length;
}

function readInterpolationEnd(input: string, index: number, options: MaskOptions): number | null {
  const char = input[index];
  const startsInterpolation = char === '$' || char === '#' || (options.variables === true && char === '@');
  if (!startsInterpolation || input[index + 1] !== '{') {
    return null;
  }
  const end = findClosingBrace(input, index + 2);
  return end === -1 ? null : end;
}

function readVariableEnd(input: string, index: number, options: MaskOptions): number | null {
  const char = input[index];
  if (options.variables !== true || (char !== '$' && char !== '@') || !isIdentifier(input[index + 1])) {
    return null;
  }
  let end = index + 2;
  while (isIdentifier(input[end])) {
    end += 1;
  }
  return end;
}

function findClosingBrace(input: string, from: number): number {
  let depth = 1;
  for (let index = from; index < input.length; index += 1) {
    const char = input[index];
    if (char === '"' || char === "'") {
      index = skipString(input, index);
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}' && (depth -= 1) === 0) {
      return index + 1;
    }
  }
  return -1;
}

function blankOut(characters: string[], start: number, end: number): void {
  for (let index = start; index < end; index += 1) {
    // Keep line breaks so masked text stays multi-line.
    if (characters[index] !== '\n' && characters[index] !== '\r') {
      characters[index] = ' ';
    }
  }
}
