import { CompatError } from '@3846masa/css-browser-compat';
import type { StyleSheetLike } from '@3846masa/css-browser-compat';
import * as csstree from '@eslint/css-tree';
import type { AtRule, ChildNode, Declaration, Document, Position, Root, Rule } from 'postcss';

import { emitCssObjectEntries, maskPreprocessorSyntax } from './css_in_js';

export type AnyPostCssNode = ChildNode | Document | Root;

export type PostCssRootLike = Document | Root;

export type AdaptPostCssOptions = {
  /** Treat the document as CSS-in-JS (object notation, `&` expansion). */
  cssInJs?: boolean | undefined;
  /** Treat the document as a preprocessor dialect (SCSS, Less, ...). */
  preprocessor?: boolean | undefined;
};

export type AdaptedPostCssDocument = {
  /** The CSSTree stylesheet parsed from `code`. */
  ast: StyleSheetLike;
  /** Serialized CSS text. Offsets in `origins` refer to this string. */
  code: string;
  /** Generated offset → original source offset. */
  origins: number[];
  /** Feature ids that are not real compatibility issues in this document. */
  suppressedFeatureIds: string[];
};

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

function hasStyledSyntax(root: PostCssRootLike): boolean {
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

/**
 * Serialize a PostCSS AST to CSS text while recording, for every generated
 * character, the offset it came from in the original source. Masking happens
 * before serialization, so the generated CSS stays parseable and offsets stay
 * meaningful.
 */
class CssSerializer {
  private readonly lineStarts: number[];
  private readonly origins: number[] = [];
  private readonly parts: string[] = [];
  private readonly preprocessor: boolean;

  constructor(
    private readonly source: string,
    options: AdaptPostCssOptions,
  ) {
    this.lineStarts = lineStartsOf(source);
    this.preprocessor = options.preprocessor ?? false;
  }

  get code(): string {
    return this.parts.join('');
  }

  get map(): number[] {
    return this.origins;
  }

  private emit(text: string, origin: (index: number) => number): void {
    for (let index = 0; index < text.length; index += 1) {
      this.parts.push(text[index] as string);
      this.origins.push(origin(index));
    }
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
    return this.offsetOf(node.source?.start);
  }

  private endOf(node: AnyPostCssNode): number {
    const start = this.startOf(node);
    const end = this.offsetOf(node.source?.end);
    return Math.max(start, end);
  }

  serialize(root: PostCssRootLike): void {
    this.visit(root, 0, false);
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
      case 'document': {
        for (const child of node.nodes) {
          this.visit(child, depth, insideRule);
        }
        break;
      }
      case 'root': {
        this.visitRoot(node, depth, insideRule);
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

  private visitRoot(node: Root, depth: number, insideRule: boolean): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    const children = node.nodes;
    // A styled template (or any root with bare declarations) is only valid
    // CSS once it is wrapped in a rule.
    const needsWrapper =
      !insideRule && (isStyledComponentRoot(node) || children.some((child) => child.type === 'decl'));

    if (needsWrapper) {
      this.emit('*{', () => start);
    }
    for (const child of children) {
      this.visit(child, depth, insideRule || needsWrapper);
    }
    if (needsWrapper) {
      this.emit('}', () => end);
    }
  }

  private visitRule(node: Rule, depth: number): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    let selector = maskPreprocessorSyntax(node.selector);
    if (selector.trim() === '') {
      // Keep the block parseable when the selector is entirely interpolated.
      selector = '*';
    }

    this.emit(selector, (index) => start + index);
    this.emit('{', () => start + selector.length);
    for (const child of node.nodes) {
      this.visit(child, depth + 1, true);
    }
    this.emit('}', () => Math.max(start, end - 1));
  }

  private visitDeclaration(node: Declaration): void {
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
      return;
    }

    const prop = rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase();
    const rawValue = node.value;
    const between = typeof node.raws['between'] === 'string' ? node.raws['between'] : ': ';
    const value = maskPreprocessorSyntax(rawValue);
    const valueStart = start + rawProp.length + between.length;

    this.emit(prop, (index) => start + index);
    this.emit(between, (index) => start + rawProp.length + index);
    this.emit(value, (index) => valueStart + index);

    if (node.important === true) {
      const important = typeof node.raws['important'] === 'string' ? node.raws['important'] : ' !important';
      this.emit(important, (index) => valueStart + rawValue.length + index);
    }
    this.emit(';', () => valueStart + rawValue.length);
  }

  private visitAtRule(node: AtRule, depth: number, insideRule: boolean): void {
    const name = node.name.toLowerCase();
    if (name === '') {
      return;
    }
    const start = this.startOf(node);
    const end = this.endOf(node);

    if (this.preprocessor) {
      const raws = node.raws as Record<string, unknown>;
      if (typeof raws['afterName'] === 'string' && raws['afterName'].includes(':')) {
        // Less variable (`@color: red`).
        return;
      }
      if (raws['identifier'] === '.' || raws['identifier'] === '#') {
        // Less mixin call (`.mixin(4px)`).
        return;
      }
      if (TRANSPARENT_AT_RULES.has(name)) {
        const children = node.nodes ?? [];
        if (insideRule) {
          for (const child of children) {
            this.visit(child, depth, true);
          }
        } else {
          // Declarations inlined at the top level must live in a rule.
          this.emit('*{', () => start);
          for (const child of children) {
            this.visit(child, depth, true);
          }
          this.emit('}', () => end);
        }
        return;
      }
      if (SKIPPED_AT_RULES.has(name)) {
        return;
      }
    }

    const params = node.params;
    const maskedParams = maskPreprocessorSyntax(params);
    const paramsStart = Math.max(start + 1 + name.length, this.source.indexOf(params, start + 1 + name.length));

    this.emit('@', () => start);
    this.emit(name, (index) => start + 1 + index);
    if (maskedParams !== '') {
      this.emit(' ', () => start + 1 + name.length);
      this.emit(maskedParams, (index) => paramsStart + index);
    }

    if (node.nodes == null) {
      this.emit(';', () => start + 1 + name.length + params.length);
      return;
    }

    const blockStart = paramsStart + params.length;
    this.emit('{', () => blockStart);
    for (const child of node.nodes) {
      this.visit(child, depth + 1, true);
    }
    this.emit('}', () => Math.max(blockStart, end - 1));
  }

  /**
   * Source regions that belong to this root but are outside its style blocks.
   * postcss-styled-syntax keeps the JavaScript around each template in
   * `raws.codeBefore`/`raws.codeAfter`, so object-notation styles are attached
   * to exactly one root even when a file has many components.
   */
  private objectRanges(root: PostCssRootLike): Array<{ end: number; start: number }> {
    if (root.type === 'document') {
      return [{ end: this.source.length, start: 0 }];
    }

    // Synthetic roots passed by tests may omit `raws`.
    const raws = (root as { raws?: Record<string, unknown> }).raws ?? {};
    const ranges: Array<{ end: number; start: number }> = [];
    const start = this.startOf(root);

    if (typeof raws['codeBefore'] === 'string') {
      ranges.push({ end: start, start: start - raws['codeBefore'].length });
    }
    if (typeof raws['codeAfter'] === 'string') {
      const end = typeof raws['styledSyntaxRangeEnd'] === 'number' ? raws['styledSyntaxRangeEnd'] : this.endOf(root);
      ranges.push({ end: this.source.length, start: end });
    }

    return ranges;
  }

  /** Expand object-notation styles that belong to this root as CSS. */
  appendObjectNotation(root: PostCssRootLike): void {
    const ranges = this.objectRanges(root);
    if (ranges.length > 0) {
      emitCssObjectEntries(this.source, ranges, (text, origin) => {
        this.emit(text, origin);
      });
    }
  }
}

export function mapStart(origins: number[], offset: number): number {
  if (origins.length === 0) {
    return 0;
  }
  return origins[Math.max(0, Math.min(offset, origins.length - 1))] ?? 0;
}

export function mapEnd(origins: number[], offset: number): number {
  if (offset <= 0) {
    return mapStart(origins, 0);
  }
  const last = origins[Math.min(offset, origins.length) - 1] ?? 0;
  return last + 1;
}

/**
 * Turn a PostCSS root/document into a masked CSS text plus its CSSTree AST,
 * with a position map back to the original file. Object-notation styles are
 * expanded to CSS here, so the shared feature extraction only ever sees a
 * CSSTree stylesheet.
 */
export function adaptPostCssRoot(
  source: string,
  root: PostCssRootLike,
  options: AdaptPostCssOptions = {},
): AdaptedPostCssDocument {
  const cssInJs = options.cssInJs === true || hasStyledSyntax(root);
  const serializer = new CssSerializer(source, options);

  serializer.serialize(root);
  serializer.appendObjectNotation(root);

  const code = serializer.code;
  let ast: StyleSheetLike;
  try {
    ast = csstree.parse(code, {
      onParseError: () => {},
      positions: true,
    }) as unknown as StyleSheetLike;
  } catch (error) {
    throw new CompatError('INVALID_AST', `Could not parse the CSS produced from the PostCSS AST: ${String(error)}`, {
      cause: error,
    });
  }

  return {
    ast,
    code,
    origins: serializer.map,
    suppressedFeatureIds: cssInJs || options.preprocessor === true ? ['selectors.nesting'] : [],
  };
}
