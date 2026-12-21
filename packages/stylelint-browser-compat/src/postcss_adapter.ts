import { CompatError } from '@3846masa/css-browser-compat';
import type { StyleSheetLike } from '@3846masa/css-browser-compat';
import * as csstree from '@eslint/css-tree';

import { maskInterpolations, maskPreprocessorSyntax } from './css_in_js/mask_interpolations';
import { extractCssObjectEntries } from './css_in_js/object_notation';
import type { CssObjectEntry } from './css_in_js/object_notation';
import { debug } from './debug';

export type PostCssPosition = {
  column: number;
  line: number;
  offset?: number | undefined;
};

export type PostCssSource = {
  end?: PostCssPosition | undefined;
  input?:
    | {
        css?: string | undefined;
        /** The complete file, when `css` is only an embedded style block. */
        document?: string | undefined;
        file?: string | undefined;
      }
    | undefined;
  start?: PostCssPosition | undefined;
};

/**
 * The minimal shape the adapter reads from a PostCSS node. The stylelint rule
 * passes its root without this package depending on PostCSS's full type.
 */
export type PostCssNodeLike = {
  important?: boolean | undefined;
  name?: string | undefined;
  nodes?: PostCssNodeLike[] | undefined;
  params?: string | undefined;
  prop?: string | undefined;
  raws?: Record<string, unknown> | undefined;
  selector?: string | undefined;
  source?: PostCssSource | undefined;
  type: string;
  value?: string | undefined;
};

export type PostCssRootLike = PostCssNodeLike & { type: 'document' | 'root' };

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

function hasStyledSyntax(root: PostCssNodeLike): boolean {
  const stack: PostCssNodeLike[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as PostCssNodeLike;
    const raws = node.raws ?? {};
    if (
      raws['isRuleLike'] === true ||
      raws['styledSyntaxRangeStart'] != null ||
      raws['styledSyntaxIsComponent'] === true
    ) {
      return true;
    }
    for (const child of node.nodes ?? []) {
      stack.push(child);
    }
  }
  return false;
}

function isStyledComponentRoot(node: PostCssNodeLike): boolean {
  const raws = node.raws ?? {};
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

  private offsetOf(position: PostCssPosition | undefined): number {
    if (position == null) {
      return 0;
    }
    if (typeof position.offset === 'number') {
      return position.offset;
    }
    const lineStart = this.lineStarts[position.line - 1] ?? 0;
    return lineStart + Math.max(0, position.column - 1);
  }

  private startOf(node: PostCssNodeLike): number {
    return this.offsetOf(node.source?.start);
  }

  private endOf(node: PostCssNodeLike): number {
    const start = this.startOf(node);
    const end = this.offsetOf(node.source?.end);
    return Math.max(start, end);
  }

  serialize(root: PostCssRootLike): void {
    this.visit(root, 0, false);
  }

  private visit(node: PostCssNodeLike, depth: number, insideRule: boolean): void {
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
        for (const child of node.nodes ?? []) {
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

  private visitRoot(node: PostCssNodeLike, depth: number, insideRule: boolean): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    const children = node.nodes ?? [];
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

  private visitRule(node: PostCssNodeLike, depth: number): void {
    const start = this.startOf(node);
    const end = this.endOf(node);
    let selector = maskPreprocessorSyntax(node.selector ?? '');
    if (selector.trim() === '') {
      // Keep the block parseable when the selector is entirely interpolated.
      selector = '*';
    }

    this.emit(selector, (index) => start + index);
    this.emit('{', () => start + selector.length);
    for (const child of node.nodes ?? []) {
      this.visit(child, depth + 1, true);
    }
    this.emit('}', () => Math.max(start, end - 1));
  }

  private visitDeclaration(node: PostCssNodeLike): void {
    const start = this.startOf(node);
    const rawProp = node.prop ?? '';
    if (
      rawProp === '' ||
      rawProp.startsWith('$') ||
      rawProp.startsWith('@') ||
      rawProp.startsWith('...') ||
      rawProp.includes('${') ||
      rawProp.includes('#{')
    ) {
      debug('skipping non-static declaration %j at offset %d', rawProp, start);
      return;
    }

    const prop = rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase();
    const rawValue = node.value ?? '';
    const between = typeof node.raws?.['between'] === 'string' ? node.raws['between'] : ': ';
    const value = maskPreprocessorSyntax(rawValue);
    const valueStart = start + rawProp.length + between.length;

    this.emit(prop, (index) => start + index);
    this.emit(between, (index) => start + rawProp.length + index);
    this.emit(value, (index) => valueStart + index);

    if (node.important === true) {
      const important = typeof node.raws?.['important'] === 'string' ? node.raws['important'] : ' !important';
      this.emit(important, (index) => valueStart + rawValue.length + index);
    }
    this.emit(';', () => valueStart + rawValue.length);
  }

  private visitAtRule(node: PostCssNodeLike, depth: number, insideRule: boolean): void {
    const name = (node.name ?? '').toLowerCase();
    if (name === '') {
      return;
    }
    const start = this.startOf(node);
    const end = this.endOf(node);

    if (this.preprocessor) {
      const raws = node.raws ?? {};
      if (typeof raws['afterName'] === 'string' && raws['afterName'].includes(':')) {
        // Less variable (`@color: red`).
        debug('skipping preprocessor variable @%s', name);
        return;
      }
      if (raws['identifier'] === '.' || raws['identifier'] === '#') {
        // Less mixin call (`.mixin(4px)`).
        debug('skipping preprocessor mixin call @%s', name);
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
        debug('skipping preprocessor directive @%s', name);
        return;
      }
    }

    const params = node.params ?? '';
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

    const raws = root.raws ?? {};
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
    if (ranges.length === 0) {
      return;
    }

    const entries = extractCssObjectEntries(this.source).filter((entry) => {
      const start = entry.type === 'decl' ? entry.keyStart : entry.type === 'rule' ? entry.selectorStart : entry.start;
      return ranges.some((range) => start >= range.start && start < range.end);
    });
    if (entries.length === 0) {
      return;
    }

    const first = entries[0];
    const wrapperStart =
      first == null
        ? 0
        : first.type === 'decl'
          ? first.keyStart
          : first.type === 'rule'
            ? first.selectorStart
            : first.start;
    this.emit('*{', () => wrapperStart);
    for (const entry of entries) {
      this.appendObjectEntry(entry, 0);
    }
    this.emit('}', () => this.source.length);
  }

  private appendObjectEntry(entry: CssObjectEntry, depth: number): void {
    assertDepth(depth);
    switch (entry.type) {
      case 'atrule': {
        this.emit('@', () => entry.start);
        this.emit(entry.name, (index) => entry.start + 1 + index);
        if (entry.params !== '') {
          this.emit(' ', () => entry.paramsStart - 1);
          this.emit(maskInterpolations(entry.params), (index) => entry.paramsStart + index);
        }
        this.emit('{', () => entry.paramsEnd);
        for (const child of entry.children) {
          this.appendObjectEntry(child, depth + 1);
        }
        this.emit('}', () => entry.paramsEnd);
        break;
      }
      case 'decl': {
        const keyLength = Math.max(1, entry.keyEnd - entry.keyStart);
        this.emit(entry.prop, (index) => entry.keyStart + Math.min(index, keyLength - 1));
        this.emit(': ', () => entry.keyEnd);

        const important = /!important\s*$/i.exec(entry.value);
        const valueText = important == null ? entry.value : entry.value.slice(0, important.index).trimEnd();
        this.emit(valueText, (index) => entry.valueStart + index);

        if (important != null) {
          const bang = entry.valueStart + important.index;
          this.emit(' !important', (index) => bang + index);
        }
        this.emit(';', () => entry.valueEnd);
        break;
      }
      case 'rule': {
        const selector = entry.selector;
        const needsPrefix = /^[>+~]/.test(selector.trim());
        if (needsPrefix) {
          this.emit('& ', () => entry.selectorStart);
        }
        this.emit(selector, (index) => entry.selectorStart + index);
        this.emit('{', () => entry.selectorEnd);
        for (const child of entry.children) {
          this.appendObjectEntry(child, depth + 1);
        }
        this.emit('}', () => entry.selectorEnd);
        break;
      }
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
