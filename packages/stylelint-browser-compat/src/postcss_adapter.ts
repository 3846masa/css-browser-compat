import { CompatError, createLocator } from '@3846masa/css-browser-compat';
import type { StyleSheetLike } from '@3846masa/css-browser-compat';
import * as csstree from '@eslint/css-tree';
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';
import MagicString from 'magic-string';
import type { ChildNode, Document, Position, Root } from 'postcss';

import { emitCssObjectEntries, maskPreprocessorSyntax } from './css_in_js';

export type AnyPostCssNode = ChildNode | Document | Root;
export type PostCssRootLike = Document | Root;

export type AdaptPostCssOptions = {
  cssInJs?: boolean | undefined;
  preprocessor?: boolean | undefined;
};

export type AdaptedPostCssDocument = {
  ast: StyleSheetLike;
  code: string;
  suppressedFeatureIds: string[];
  /** Map a generated offset to a 1-based line / column in the original file. */
  toOriginalPosition: (offset: number) => { column: number; line: number } | null;
};

type Range = { end: number; start: number };

const MAX_NESTING_DEPTH = 256;

/** Preprocessor blocks whose contents are still authored CSS. */
const TRANSPARENT_AT_RULES = new Set(['at-root', 'each', 'else', 'for', 'function', 'if', 'mixin', 'while']);

/** Preprocessor directives that produce no CSS we can analyse. */
const SKIPPED_AT_RULES = new Set([
  'content',
  'debug',
  'error',
  'extend',
  'forward',
  'include',
  'plugin',
  'return',
  'use',
  'warn',
]);

function assertDepth(depth: number): void {
  if (depth > MAX_NESTING_DEPTH) {
    throw new CompatError(
      'TOO_DEEP',
      `The CSS is nested more than ${String(MAX_NESTING_DEPTH)} levels deep to process.`,
    );
  }
}

function lineStartsOf(source: string): number[] {
  const lineStarts = [0];
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '\n' || (character === '\r' && source[index + 1] !== '\n')) {
      lineStarts.push(index + 1);
    }
  }
  return lineStarts;
}

function hasStyledSyntax(root: AnyPostCssNode): boolean {
  const stack: AnyPostCssNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as AnyPostCssNode;
    const raws = (node.raws ?? {}) as Record<string, unknown>;
    if (
      raws['isRuleLike'] === true ||
      raws['styledSyntaxRangeStart'] != null ||
      raws['styledSyntaxIsComponent'] === true
    ) {
      return true;
    }
    if ('nodes' in node) {
      for (const child of node.nodes ?? []) {
        stack.push(child);
      }
    }
  }
  return false;
}

function isStyledComponentRoot(node: AnyPostCssNode): boolean {
  const raws = (node.raws ?? {}) as Record<string, unknown>;
  return raws['styledSyntaxIsComponent'] === true || raws['isRuleLike'] === true;
}

/** Root nodes that carry CSS text; embedded style blocks are flattened. */
function collectRoots(node: AnyPostCssNode, roots: Root[]): void {
  if (node.type !== 'root' && node.type !== 'document') {
    return;
  }
  const children = node.nodes;
  const nested = children.filter((child) => {
    const type = (child as AnyPostCssNode).type;
    return type === 'root' || type === 'document';
  });
  const other = children.filter((child) => {
    const type = (child as AnyPostCssNode).type;
    return type !== 'root' && type !== 'document' && type !== 'comment';
  });
  if (nested.length > 0 && other.length === 0) {
    for (const child of nested) {
      collectRoots(child, roots);
    }
  } else if (node.type === 'root') {
    roots.push(node);
  }
}

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.filter((range) => range.end > range.start).sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last != null && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/**
 * Edits the original source into CSS with magic-string. Everything that stays
 * in the output keeps its original characters, so the generated source map is
 * exact for the text that is actually analysed.
 */
class CssSourceMapEditor {
  private readonly lineStarts: number[];
  private readonly magic: MagicString;
  private readonly preprocessor: boolean;
  private readonly root: PostCssRootLike;
  private readonly source: string;

  constructor(source: string, root: PostCssRootLike, options: AdaptPostCssOptions) {
    this.source = source;
    this.root = root;
    this.magic = new MagicString(source);
    this.lineStarts = lineStartsOf(source);
    this.preprocessor = options.preprocessor ?? false;
  }

  get code(): string {
    return this.magic.toString();
  }

  generateMap(sourceName: string): TraceMap {
    const raw = this.magic.generateMap({ hires: true, includeContent: true, source: sourceName });
    // MagicString's SourceMap has an optional `file`; TraceMap requires string | null.
    return new TraceMap(raw as never);
  }

  private offsetOf(position: Position | undefined): number {
    if (position == null) {
      return 0;
    }
    if (typeof position.offset === 'number') {
      return position.offset;
    }
    const lineStart = this.lineStarts[position.line - 1] ?? 0;
    return lineStart + Math.max(0, position.column - 1);
  }

  private startOf(node: AnyPostCssNode): number {
    if (node.source?.start != null) {
      return this.offsetOf(node.source.start);
    }
    // Synthetic roots may only carry positions on their children.
    if ('nodes' in node) {
      const first = node.nodes?.[0];
      if (first != null) {
        return this.startOf(first);
      }
    }
    return 0;
  }

  private endOf(node: AnyPostCssNode): number {
    const start = this.startOf(node);
    const end = this.offsetOf(node.source?.end);
    if (end > start) {
      return end;
    }
    let fallback = start;
    if ('nodes' in node) {
      for (const child of node.nodes ?? []) {
        fallback = Math.max(fallback, this.endOf(child));
      }
    }
    return fallback;
  }

  private mask(start: number, end: number, placeholder = ''): void {
    if (end <= start) {
      return;
    }
    const text = this.source.slice(start, end);
    const masked = maskPreprocessorSyntax(text);
    // Overwrite only the changed runs: untouched characters keep their exact
    // mapping, which is what makes positions after an interpolation correct.
    for (let index = 0; index < text.length;) {
      if (masked[index] === text[index]) {
        index += 1;
        continue;
      }
      const runStart = index;
      while (index < text.length && masked[index] !== text[index]) {
        index += 1;
      }
      this.magic.overwrite(start + runStart, start + index, masked.slice(runStart, index));
    }
    if (placeholder !== '' && masked.trim() === '') {
      this.magic.appendLeft(start, placeholder);
    }
  }

  private drop(start: number, end: number): void {
    if (end > start) {
      this.magic.remove(start, end);
    }
  }

  private objectRanges(): Range[] {
    if (this.root.type === 'document') {
      return [{ end: this.source.length, start: 0 }];
    }
    const raws = (this.root as { raws?: Record<string, unknown> }).raws ?? {};
    const ranges: Range[] = [];
    const start = this.startOf(this.root);
    if (typeof raws['codeBefore'] === 'string') {
      ranges.push({ end: start, start: start - raws['codeBefore'].length });
    }
    if (typeof raws['codeAfter'] === 'string') {
      const end =
        typeof raws['styledSyntaxRangeEnd'] === 'number' ? raws['styledSyntaxRangeEnd'] : this.endOf(this.root);
      ranges.push({ end: this.source.length, start: end });
    }
    return ranges;
  }

  private visitRoot(root: Root): void {
    const start = this.startOf(root);
    const end = this.endOf(root);
    const children = root.nodes;
    const wrap = isStyledComponentRoot(root) || children.some((child) => child.type === 'decl');
    if (wrap) {
      this.magic.appendLeft(start, '*{');
      this.magic.appendLeft(end, '}');
    }
    for (const child of children) {
      this.visit(child, 0, wrap);
    }
  }

  private visit(node: AnyPostCssNode, depth: number, insideRule: boolean): void {
    assertDepth(depth);
    switch (node.type) {
      case 'atrule': {
        this.visitAtRule(node, depth, insideRule);
        break;
      }
      case 'decl': {
        this.visitDeclaration(node);
        break;
      }
      case 'document':
      case 'root': {
        for (const child of node.nodes) {
          this.visit(child, depth, insideRule);
        }
        break;
      }
      case 'rule': {
        this.visitRule(node, depth);
        break;
      }
      default: {
        break;
      }
    }
  }

  private visitRule(node: ChildNode & { type: 'rule' }, depth: number): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    const selectorEnd = start + node.selector.length;
    this.mask(start, selectorEnd, '*');

    const first = node.nodes[0];
    if (first != null) {
      const firstStart = this.startOf(first);
      if (!this.source.slice(selectorEnd, firstStart).includes('{')) {
        this.magic.appendLeft(firstStart, '{');
        this.magic.appendLeft(end, '}');
      }
      for (const child of node.nodes) {
        this.visit(child, depth + 1, true);
      }
    }
  }

  private visitDeclaration(node: ChildNode & { type: 'decl' }): void {
    const start = this.startOf(node);
    const rawProp = node.prop;
    if (
      rawProp === '' ||
      rawProp.startsWith('$') ||
      rawProp.startsWith('@') ||
      rawProp.startsWith('...') ||
      rawProp.includes('${') ||
      rawProp.includes('#{')
    ) {
      this.drop(start, this.endOf(node));
      return;
    }

    const between = typeof node.raws['between'] === 'string' ? node.raws['between'] : ': ';
    const valueStart = start + rawProp.length + between.length;
    this.mask(valueStart, valueStart + node.value.length);

    const end = Math.max(this.endOf(node), valueStart + node.value.length);
    if (this.source[end - 1] !== ';') {
      this.magic.appendLeft(end, ';');
    }
  }

  private visitAtRule(node: ChildNode & { type: 'atrule' }, depth: number, insideRule: boolean): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    const name = node.name.toLowerCase();

    if (this.preprocessor) {
      const raws = node.raws as Record<string, unknown>;
      if (typeof raws['afterName'] === 'string' && raws['afterName'].includes(':')) {
        this.drop(start, end);
        return;
      }
      if (raws['identifier'] === '.' || raws['identifier'] === '#') {
        this.drop(start, end);
        return;
      }
      if (TRANSPARENT_AT_RULES.has(name)) {
        const children = node.nodes ?? [];
        if (children.length === 0) {
          this.drop(start, end);
          return;
        }
        const first = this.startOf(children[0] as AnyPostCssNode);
        const last = this.endOf(children[children.length - 1] as AnyPostCssNode);
        this.drop(start, first);
        this.drop(last, end);
        const wrap = !insideRule;
        if (wrap) {
          this.magic.appendLeft(first, '*{');
          this.magic.appendLeft(last, '}');
        }
        for (const child of children) {
          this.visit(child, depth, wrap || insideRule);
        }
        return;
      }
      if (SKIPPED_AT_RULES.has(name)) {
        this.drop(start, end);
        return;
      }
    }

    const paramsStart = Math.max(start + 1 + name.length, this.source.indexOf(node.params, start + 1 + name.length));
    this.mask(paramsStart, paramsStart + node.params.length);

    if (node.nodes != null) {
      const first = node.nodes[0];
      if (first != null) {
        const firstStart = this.startOf(first);
        if (!this.source.slice(paramsStart + node.params.length, firstStart).includes('{')) {
          this.magic.appendLeft(firstStart, '{');
          this.magic.appendLeft(end, '}');
        }
        for (const child of node.nodes) {
          this.visit(child, depth + 1, true);
        }
      }
    }
  }

  edit(): { code: string; map: TraceMap; objectRanges: Range[]; rootRanges: Range[] } {
    const roots: Root[] = [];
    collectRoots(this.root, roots);
    for (const root of roots) {
      this.visitRoot(root);
    }
    const rootRanges = roots.map((root) => ({ end: this.endOf(root), start: this.startOf(root) }));
    const objectRanges = emitCssObjectEntries(this.source, this.objectRanges(), this.magic);

    const kept = mergeRanges([...rootRanges, ...objectRanges]);
    let cursor = 0;
    for (const range of kept) {
      this.drop(cursor, range.start);
      cursor = Math.max(cursor, range.end);
    }
    this.drop(cursor, this.source.length);

    return { code: this.code, map: this.generateMap('input.css'), objectRanges, rootRanges };
  }
}

/**
 * Turn a PostCSS root/document into a masked CSS text plus its CSSTree AST.
 * A standard source map is generated from magic-string and exposed through
 * `toOriginalPosition`, so diagnostics can be mapped back to the file.
 */
export function adaptPostCssRoot(
  source: string,
  root: PostCssRootLike,
  options: AdaptPostCssOptions = {},
): AdaptedPostCssDocument {
  const cssInJs = options.cssInJs === true || hasStyledSyntax(root);
  const editor = new CssSourceMapEditor(source, root, options);
  const { code, map } = editor.edit();

  const ast = csstree.parse(code, { onParseError: () => {}, positions: true }) as unknown as StyleSheetLike;
  const locator = createLocator(code);
  const toOriginalPosition = (offset: number): { column: number; line: number } | null => {
    const clamped = Math.max(0, Math.min(offset, code.length));
    const target = Math.min(clamped, Math.max(0, code.length - 1));
    const position = locator.toPosition(target);
    const original = originalPositionFor(map, { column: position.column, line: position.line });
    if (original.line == null) {
      return null;
    }
    return { column: original.column + (clamped > target ? 1 : 0) + 1, line: original.line };
  };

  return {
    ast,
    code,
    suppressedFeatureIds: cssInJs || options.preprocessor === true ? ['selectors.nesting'] : [],
    toOriginalPosition,
  };
}
