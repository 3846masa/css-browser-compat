import { lint } from '@3846masa/css-browser-compat';
import type { Diagnostic, Options, StyleSheetLike } from '@3846masa/css-browser-compat';
import * as csstree from '@eslint/css-tree';
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';
import MagicString from 'magic-string';

/**
 * Minimal structural view of a PostCSS node.
 *
 * The adapter deliberately does not depend on `postcss` (stylelint brings it),
 * so only the fields this module reads are declared here.
 */
export type PostcssNode = {
  mixin?: boolean | undefined;
  name?: string | undefined;
  nodes?: PostcssNode[] | undefined;
  params?: string | undefined;
  prop?: string | undefined;
  raws?: Record<string, unknown> | undefined;
  selector?: string | undefined;
  source?:
    | {
        end?: { column: number; line: number; offset?: number | undefined } | undefined;
        input?: { css: string; document?: string | undefined; file?: string | undefined } | undefined;
        start?: { column: number; line: number; offset?: number | undefined } | undefined;
      }
    | undefined;
  type: string;
  value?: string | undefined;
  variable?: boolean | undefined;
};

export type PostcssRoot = PostcssNode & { type: 'root' };

type Range = [start: number, end: number];

/**
 * Offset of a PostCSS position inside `text`.
 *
 * PostCSS lines are 1-based and columns are 1-based.
 */
function positionToOffset(
  text: string,
  position: { column: number; line: number; offset?: number | undefined },
): number {
  if (position.offset != null) {
    return position.offset;
  }

  let offset = 0;
  for (let line = 1; line < position.line; line += 1) {
    const next = text.indexOf('\n', offset);
    if (next === -1) {
      return text.length;
    }
    offset = next + 1;
  }
  return Math.min(offset + position.column - 1, text.length);
}

function createOffsetIndex(text: string): (line: number, column: number) => number {
  const lineStarts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      lineStarts.push(index + 1);
    }
  }

  return (line, column) => {
    const lineStart = lineStarts[Math.max(0, Math.min(line - 1, lineStarts.length - 1))] ?? 0;
    return Math.min(lineStart + column, text.length);
  };
}

function createPositionIndex(text: string): (offset: number) => { column: number; line: number } {
  const lineStarts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      lineStarts.push(index + 1);
    }
  }

  return (offset) => {
    const clamped = Math.max(0, Math.min(offset, text.length));
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((lineStarts[middle] as number) <= clamped) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return { column: clamped - (lineStarts[low] as number), line: low + 1 };
  };
}

function skipString(text: string, index: number): number {
  const quote = text[index];
  let cursor = index + 1;
  while (cursor < text.length) {
    const char = text[cursor];
    if (char === '\\') {
      cursor += 2;
      continue;
    }
    if (char === quote) {
      return cursor + 1;
    }
    cursor += 1;
  }
  return text.length;
}

function skipLineComment(text: string, index: number): number {
  const end = text.indexOf('\n', index);
  return end === -1 ? text.length : end;
}

function skipBlockComment(text: string, index: number): number {
  const end = text.indexOf('*/', index + 2);
  return end === -1 ? text.length : end + 2;
}

/**
 * End (exclusive) of a `{ ... }` interpolation that starts at `openIndex`.
 */
function scanInterpolation(text: string, openIndex: number): number | null {
  let depth = 0;
  for (let index = openIndex; index < text.length; index += 1) {
    const char = text[index] as string;
    const next = text[index + 1];
    if (char === '"' || char === "'" || char === '`') {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '/' && next === '/') {
      index = skipLineComment(text, index) - 1;
      continue;
    }
    if (char === '/' && next === '*') {
      index = skipBlockComment(text, index) - 1;
      continue;
    }
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }
  return null;
}

/**
 * Ranges of template-literal / preprocessor interpolations (`${...}`,
 * `#{...}`, `@{...}`). They are masked with same-length whitespace so that
 * every offset after them stays valid.
 */
function findInterpolations(text: string): Range[] {
  const ranges: Range[] = [];
  for (let index = 0; index < text.length - 1; index += 1) {
    const char = text[index];
    if ((char === '$' || char === '#' || char === '@') && text[index + 1] === '{') {
      const end = scanInterpolation(text, index + 1);
      if (end != null) {
        ranges.push([index, end]);
        index = end - 1;
      }
    }
  }
  return ranges;
}

function isInside(ranges: Range[], offset: number): number | null {
  for (const [start, end] of ranges) {
    if (offset >= start && offset < end) {
      return end;
    }
  }
  return null;
}

function hasVisibleText(text: string, from: number, to: number, interpolations: Range[]): boolean {
  for (let index = from; index < to; index += 1) {
    const interpolationEnd = isInside(interpolations, index);
    if (interpolationEnd != null) {
      index = interpolationEnd - 1;
      continue;
    }
    if (/\S/.test(text[index] as string)) {
      return true;
    }
  }
  return false;
}

function findTopLevelChar(
  text: string,
  from: number,
  to: number,
  targets: string,
  interpolations: Range[],
): number | null {
  for (let index = from; index < to; index += 1) {
    const interpolationEnd = isInside(interpolations, index);
    if (interpolationEnd != null) {
      index = interpolationEnd - 1;
      continue;
    }
    const char = text[index] as string;
    if (char === '"' || char === "'") {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      index = skipBlockComment(text, index) - 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      index = skipLineComment(text, index) - 1;
      continue;
    }
    if (targets.includes(char)) {
      return index;
    }
  }
  return null;
}

function maskText(text: string): string {
  let masked = '';
  for (const char of text) {
    masked += char === '\n' || char === '\r' ? char : ' ';
  }
  return masked;
}

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last != null && range[0] <= last[1]) {
      last[1] = Math.max(last[1], range[1]);
    } else {
      merged.push([range[0], range[1]]);
    }
  }
  return merged;
}

/**
 * Mask `$variable`, `@variable` and preprocessor flags inside a value/params
 * range. CSS has no meaning for these tokens, so blanking them keeps the
 * generated stylesheet parseable without moving any offset.
 */
function collectVariableMasks(text: string, from: number, to: number, masks: Range[]): void {
  for (let index = from; index < to; index += 1) {
    const char = text[index] as string;
    if (char === '"' || char === "'") {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '$' || char === '@') {
      let end = index + 1;
      while (end < to && /[\w-]/.test(text[end] as string)) {
        end += 1;
      }
      if (end > index + 1) {
        masks.push([index, end]);
        index = end - 1;
      }
      continue;
    }
    if (char === '!') {
      const match = /^!(default|global)/.exec(text.slice(index, index + 8));
      if (match != null) {
        masks.push([index, index + match[0].length]);
        index += match[0].length - 1;
      }
    }
  }
}

function findMatchingParen(text: string, openIndex: number, to: number): number | null {
  let depth = 0;
  for (let index = openIndex; index < to; index += 1) {
    const char = text[index];
    if (char === '"' || char === "'") {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return null;
}

function sanitizeSelector(text: string, from: number, to: number, interpolations: Range[], masks: Range[]): void {
  for (let index = from; index < to; index += 1) {
    const interpolationEnd = isInside(interpolations, index);
    if (interpolationEnd != null) {
      index = interpolationEnd - 1;
      continue;
    }
    const char = text[index];
    if (char === '"' || char === "'") {
      index = skipString(text, index) - 1;
      continue;
    }
    if (char === '%') {
      // `%placeholder` is SCSS-only; blanking `%` leaves a valid type selector.
      masks.push([index, index + 1]);
      continue;
    }
    if (char === '(') {
      const close = findMatchingParen(text, index, to);
      if (close != null && /[@$]/.test(text.slice(index, close))) {
        // Less mixin definitions like `.mixin(@x)`: drop the parameter list.
        masks.push([index, close + 1]);
        index = close;
      }
      continue;
    }
    if (char === ':' && /^\s*$/.test(text.slice(index + 1, to))) {
      // SCSS nested properties (`font: { ... }`).
      masks.push([index, index + 1]);
    }
  }
}

type SerializedPostcss = {
  code: string;
  map: unknown;
  originalCode: string;
  prefixLength: number;
};

/**
 * Serialize a PostCSS root to CSS text.
 *
 * Text that belongs to a CSS node (selectors, declarations, at-rule preludes,
 * braces and semicolons) is kept byte-for-byte. Everything else - template
 * literal syntax, preprocessor variables, line comments - is replaced by
 * same-length whitespace, so line and column numbers never move. Missing
 * braces/semicolons (e.g. SugarSS) are inserted, and declaration-only roots
 * are wrapped in a synthetic rule.
 */
export function serializePostcssRoot(root: PostcssRoot): SerializedPostcss {
  const input = root.source?.input;
  if (input == null) {
    throw new Error('The PostCSS root has no source input.');
  }
  const text = input.css;
  const document = input.document ?? text;
  const baseOffset = root.source?.start == null ? 0 : positionToOffset(document, root.source.start);

  const interpolations = findInterpolations(text);
  const keeps: Range[] = [];
  const masks: Range[] = [];
  const insertions: Array<{ index: number; text: string }> = [];

  const relative = (offset: number): number => Math.max(0, Math.min(offset - baseOffset, text.length));

  const keep = (start: number, end: number): void => {
    if (end > start) {
      keeps.push([Math.max(0, start), Math.min(end, text.length)]);
    }
  };

  const insert = (index: number, value: string): void => {
    insertions.push({ index: Math.max(0, Math.min(index, text.length)), text: value });
  };

  // Returns the furthest source offset consumed by the node (or a descendant).
  const walk = (node: PostcssNode): number => {
    const source = node.source;
    if (source?.start == null) {
      let childEnd = 0;
      for (const child of node.nodes ?? []) {
        childEnd = Math.max(childEnd, walk(child));
      }
      return childEnd;
    }

    const start = relative(positionToOffset(document, source.start));
    const end = source.end == null ? start : relative(positionToOffset(document, source.end));
    let consumed = end;

    switch (node.type) {
      case 'decl': {
        if (node.variable === true || node.prop?.startsWith('$') === true || node.prop?.includes('#{') === true) {
          return end;
        }
        keep(start, end);
        collectVariableMasks(text, start, end, masks);

        let next = end;
        while (next < text.length && /\s/.test(text[next] as string)) {
          next += 1;
        }
        if (text[next] === ';') {
          keep(next, next + 1);
        } else if (text[next] !== '}') {
          insert(end, ';');
        }
        return consumed;
      }
      case 'rule': {
        for (const child of node.nodes ?? []) {
          consumed = Math.max(consumed, walk(child));
        }

        const brace = findTopLevelChar(text, start, end, '{', interpolations);
        if (brace == null && (node.nodes == null || node.nodes.length === 0)) {
          // A mixin call such as `.mixin(blue);` has no block and is not CSS.
          return consumed;
        }
        const selectorEnd = brace ?? Math.min(end, start + (node.selector?.length ?? 0));
        keep(start, brace != null ? brace + 1 : selectorEnd);
        if (brace == null) {
          insert(selectorEnd, '{');
        }
        sanitizeSelector(text, start, selectorEnd, interpolations, masks);
        if (!hasVisibleText(text, start, selectorEnd, interpolations)) {
          // A selector made only of an interpolation still needs a subject.
          insert(start, 'a');
        }

        if (text[end - 1] === '}') {
          keep(end - 1, end);
        } else {
          insert(consumed, '}');
        }
        return consumed;
      }
      case 'atrule': {
        for (const child of node.nodes ?? []) {
          consumed = Math.max(consumed, walk(child));
        }

        if (node.variable === true || (node.mixin === true && node.nodes == null)) {
          return consumed;
        }
        const brace = findTopLevelChar(text, start, end, '{', interpolations);
        const semicolon = findTopLevelChar(text, start, end, ';', interpolations);
        // The at-rule name itself is not a Less variable (`@media`, `@mixin`).
        const nameEnd = start + 1 + (node.name?.length ?? 0);
        if (brace != null && (semicolon == null || brace < semicolon)) {
          keep(start, brace + 1);
          collectVariableMasks(text, nameEnd, brace, masks);
          if (text[end - 1] === '}') {
            keep(end - 1, end);
          } else {
            insert(consumed, '}');
          }
        } else if (semicolon != null) {
          keep(start, semicolon + 1);
          collectVariableMasks(text, nameEnd, semicolon, masks);
        } else {
          keep(start, end);
          collectVariableMasks(text, nameEnd, end, masks);
          if (node.nodes != null) {
            insert(end, '{');
            insert(consumed, '}');
            if (node.name?.toLowerCase() === 'media' && !hasVisibleText(text, nameEnd, end, interpolations)) {
              insert(nameEnd, ' all');
            }
          } else {
            let next = end;
            while (next < text.length && /\s/.test(text[next] as string)) {
              next += 1;
            }
            if (text[next] === ';') {
              keep(next, next + 1);
            } else if (text[next] !== '}') {
              insert(end, ';');
            }
          }
        }
        return consumed;
      }
      case 'comment': {
        return end;
      }
      default: {
        for (const child of node.nodes ?? []) {
          consumed = Math.max(consumed, walk(child));
        }
        return consumed;
      }
    }
  };

  for (const child of root.nodes ?? []) {
    walk(child);
  }

  const needsWrapper =
    root.nodes?.some(
      (node) =>
        (node.type === 'decl' &&
          node.variable !== true &&
          node.prop?.startsWith('$') !== true &&
          node.prop?.includes('#{') !== true) ||
        (node.type === 'rule' && node.selector != null && /^\s*&/.test(node.selector)),
    ) ?? false;

  const mergedKeeps = mergeRanges(keeps);

  const magic = new MagicString(text);
  const editedRanges: Range[] = [];

  // Mask everything that no node claimed.
  let cursor = 0;
  for (const [start, end] of mergedKeeps) {
    if (start > cursor) {
      magic.overwrite(cursor, start, maskText(text.slice(cursor, start)));
      editedRanges.push([cursor, start]);
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < text.length) {
    magic.overwrite(cursor, text.length, maskText(text.slice(cursor)));
    editedRanges.push([cursor, text.length]);
  }

  // Mask interpolations and preprocessor variables inside kept text.
  const innerMasks = mergeRanges([...interpolations, ...masks]);
  for (const [start, end] of innerMasks) {
    for (const [keepStart, keepEnd] of mergedKeeps) {
      const from = Math.max(start, keepStart);
      const to = Math.min(end, keepEnd);
      if (to > from) {
        magic.overwrite(from, to, maskText(text.slice(from, to)));
        editedRanges.push([from, to]);
      }
    }
  }

  // insert() must not split an edited chunk. Closing braces are placed after
  // the last child, which can be a fully masked node (e.g. a trailing comment
  // in SugarSS), so move such insertions to the end of the edited range.
  const adjustIndex = (index: number): number => {
    let adjusted = index;
    for (const [start, end] of editedRanges) {
      if (adjusted > start && adjusted < end) {
        adjusted = end;
      }
    }
    return adjusted;
  };

  for (const { index, text: value } of insertions.sort((a, b) => a.index - b.index)) {
    magic.appendLeft(adjustIndex(index), value);
  }

  if (needsWrapper) {
    magic.prepend('a{');
    magic.append('}');
  }

  const map = magic.generateMap({
    hires: true,
    includeContent: true,
    source: input.file ?? '<input>',
  });

  return {
    code: magic.toString(),
    map,
    originalCode: text,
    prefixLength: needsWrapper ? 2 : 0,
  };
}

/**
 * Lint a PostCSS root and return diagnostics whose offsets are relative to
 * `root.source.input.css` (the coordinate system stylelint's report uses).
 */
export function lintPostcssRoot(root: PostcssRoot, options: Options, filename?: string): Diagnostic[] {
  const { code, map, originalCode, prefixLength } = serializePostcssRoot(root);

  const ast = csstree.parse(code, {
    onParseError: () => {},
    positions: true,
  }) as StyleSheetLike;

  const generated = lint(code, ast, options, filename == null ? {} : { filename });

  const traceMap = new TraceMap(map as ConstructorParameters<typeof TraceMap>[0]);
  const generatedPosition = createPositionIndex(code);
  const originalOffset = createOffsetIndex(originalCode);

  const mapOffset = (offset: number): number => {
    const position = generatedPosition(offset);
    const original = originalPositionFor(traceMap, {
      column: position.column,
      line: position.line,
    }) as { column: number | null; line: number | null };
    if (original.line != null && original.column != null) {
      return originalOffset(original.line, original.column);
    }
    // Masking preserves length, so only the synthetic wrapper can shift a
    // position when the source map has no mapping (e.g. inside inserted text).
    return Math.max(0, Math.min(offset - prefixLength, originalCode.length));
  };

  return generated.map((diagnostic) => ({
    ...diagnostic,
    end: diagnostic.end > diagnostic.start ? mapOffset(diagnostic.end - 1) + 1 : mapOffset(diagnostic.end),
    start: mapOffset(diagnostic.start),
  }));
}
