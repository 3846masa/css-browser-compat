import * as csstree from '@eslint/css-tree';
import type { Atrule as CssAtrule, Declaration as CssDeclaration, Rule as CssRule } from '@eslint/css-tree';

import { maskPreprocessorSyntax } from '~/css_in_js/mask_interpolations';
import { extractCssObjectEntries } from '~/css_in_js/object_notation';
import type { CssObjectAtRule, CssObjectDeclaration, CssObjectEntry, CssObjectRule } from '~/css_in_js/object_notation';
import { debug } from '~/debug';
import { SourceView } from '~/document';
import type { AtRule, Declaration, DocumentNode, Root, Rule } from '~/document';
import { CompatError } from '~/errors';
import { assertNestingDepth } from '~/limits';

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
 * The minimal shape core reads from a PostCSS node. Adapters pass the AST they
 * already have without depending on PostCSS's full type.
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

/**
 * A PostCSS container that can be linted. `document` is the container
 * postcss-html and postcss-styled-syntax use for embedded style blocks; its
 * children are roots.
 */
export type PostCssRootLike = PostCssNodeLike & { type: 'document' | 'root' };

export function isPostCssRootLike(value: unknown): value is PostCssRootLike {
  if (value == null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  const type = record['type'];
  return (type === 'root' || type === 'document') && Array.isArray(record['nodes']);
}

type WrapState = {
  componentRoot: boolean;
  depth: number;
};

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

function eachNodes<T>(nodes: T[], callback: (node: T, index: number) => unknown): void {
  for (const [index, node] of nodes.entries()) {
    if (callback(node, index) === false) {
      return;
    }
  }
}

function hasStyledSyntax(node: PostCssNodeLike): boolean {
  const stack: PostCssNodeLike[] = [node];
  while (stack.length > 0) {
    const current = stack.pop() as PostCssNodeLike;
    const raws = current.raws ?? {};
    if (
      raws['isRuleLike'] === true ||
      raws['styledSyntaxRangeStart'] != null ||
      raws['styledSyntaxIsComponent'] === true
    ) {
      return true;
    }
    for (const child of current.nodes ?? []) {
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
 * Shift every CSSTree location by `delta`. A prelude parsed on its own starts
 * at offset 0; shifting maps it back onto the original document.
 */
function shiftLocations(node: csstree.CssNode, delta: number): void {
  if (delta === 0) {
    return;
  }
  csstree.walk(node, (child) => {
    if (child.loc == null) {
      return;
    }
    child.loc.start.offset += delta;
    child.loc.end.offset += delta;
  });
}

function walkWrappedDeclarations(
  nodes: DocumentNode[],
  callback: (declaration: Declaration, index: number) => unknown,
): void {
  let index = 0;
  const visit = (list: DocumentNode[]): void => {
    for (const child of list) {
      if (child.type === 'decl') {
        callback(child, index);
        index += 1;
      } else if (child.type === 'rule') {
        visit(child.nodes);
      } else {
        visit(child.nodes ?? []);
      }
    }
  };
  visit(nodes);
}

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

/**
 * PostCSS-backed view of the document. It keeps the collectors untouched
 * while reading the AST that stylelint (and its custom syntaxes) already
 * produced, so positions always refer to the original file.
 */
export class PostCssDocumentView extends SourceView {
  private readonly cssInJs: boolean;
  private readonly lineStarts: number[];
  private readonly preprocessor: boolean;

  constructor(
    source: string,
    root: PostCssRootLike,
    options: { cssInJs?: boolean | undefined; preprocessor?: boolean | undefined } = {},
  ) {
    super(source);
    this.lineStarts = lineStartsOf(source);
    this.cssInJs = options.cssInJs ?? hasStyledSyntax(root);
    this.preprocessor = options.preprocessor ?? false;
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

  private requireStart(node: PostCssNodeLike): number {
    const start = node.source?.start;
    if (start == null) {
      throw new CompatError('INVALID_AST', 'PostCSS nodes must have source positions.');
    }
    return this.offsetOf(start);
  }

  private positionOf(offset: number): { column: number; line: number } {
    const clamped = Math.max(0, Math.min(offset, this.source.length));
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((this.lineStarts[middle] as number) <= clamped) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const lineStart = this.lineStarts[low] as number;
    return { column: clamped - lineStart + 1, line: low + 1 };
  }

  private loc(start: number, end: number): csstree.CssLocationRange {
    const startPosition = this.positionOf(start);
    const endPosition = this.positionOf(end);
    return {
      end: { column: endPosition.column, line: endPosition.line, offset: end },
      source: '',
      start: { column: startPosition.column, line: startPosition.line, offset: start },
    };
  }

  private rawNode(value: string, start: number, end: number): csstree.Raw {
    return { loc: this.loc(start, end), type: 'Raw', value };
  }

  private parseSelectorPrelude(selector: string, start: number): csstree.Raw | csstree.SelectorList {
    if (selector.trim() === '') {
      return this.rawNode(selector, start, start + selector.length);
    }
    try {
      const list = csstree.parse(selector, { context: 'selectorList', positions: true }) as csstree.SelectorList;
      shiftLocations(list, start);
      return list;
    } catch (error) {
      debug('could not parse selector %j at offset %d: %s', selector, start, String(error));
      return this.rawNode(selector, start, start + selector.length);
    }
  }

  private parseAtRulePrelude(
    atRuleStart: number,
    name: string,
    params: string,
    paramsStart: number,
  ): csstree.CssNode | null {
    if (params.trim() === '') {
      return null;
    }
    const paramsEnd = paramsStart + params.length;
    const candidate = `${this.source.slice(atRuleStart, paramsEnd)} {}`;
    try {
      const ast = csstree.parse(candidate, { positions: true }) as csstree.StyleSheet;
      const atrule = ast.children.first as csstree.Atrule | null;
      const prelude = atrule?.prelude ?? null;
      if (prelude != null) {
        shiftLocations(prelude, atRuleStart);
      }
      return prelude;
    } catch (error) {
      debug('could not parse @%s prelude %j at offset %d: %s', name, params, paramsStart, String(error));
      return this.rawNode(params, paramsStart, paramsEnd);
    }
  }

  private appendNodes(nodes: PostCssNodeLike[], target: DocumentNode[], state: WrapState): void {
    for (const node of nodes) {
      assertNestingDepth(state.depth, 'stylesheet');
      switch (node.type) {
        case 'atrule': {
          if (!this.preprocessor || !this.appendPreprocessorAtRule(node, target, state)) {
            target.push(this.wrapAtRule(node, state));
          }
          break;
        }
        case 'decl': {
          const declaration = this.wrapDeclaration(node);
          if (declaration != null) {
            target.push(declaration);
          }
          break;
        }
        case 'document':
        case 'root': {
          // postcss-styled-syntax and postcss-html nest a root per embedded
          // style block. Treat it as a transparent container.
          this.appendNodes(node.nodes ?? [], target, {
            componentRoot: isStyledComponentRoot(node),
            depth: state.depth,
          });
          break;
        }
        case 'rule': {
          target.push(this.wrapRule(node, state));
          break;
        }
        default: {
          break;
        }
      }
    }
  }

  /**
   * Inline preprocessor control flow and mixin definitions, and drop
   * directive-only at-rules. Returns true when the node was consumed.
   *
   * It only runs for inputs classified as preprocessors: `@mixin` and
   * `@function` are real CSS at-rules too, so plain CSS keeps reporting them.
   */
  private appendPreprocessorAtRule(node: PostCssNodeLike, target: DocumentNode[], state: WrapState): boolean {
    const name = (node.name ?? '').toLowerCase();
    const raws = node.raws ?? {};

    if (typeof raws['afterName'] === 'string' && raws['afterName'].includes(':')) {
      // Less variable (`@color: red`).
      debug('skipping preprocessor variable @%s', name);
      return true;
    }
    if (raws['identifier'] === '.' || raws['identifier'] === '#') {
      // Less mixin call (`.mixin(4px)`).
      debug('skipping preprocessor mixin call @%s', name);
      return true;
    }
    if (TRANSPARENT_AT_RULES.has(name)) {
      if (node.nodes != null) {
        this.appendNodes(node.nodes, target, state);
      }
      return true;
    }
    if (SKIPPED_AT_RULES.has(name)) {
      debug('skipping preprocessor directive @%s', name);
      return true;
    }
    return false;
  }

  private wrapAtRule(node: PostCssNodeLike, state: WrapState): AtRule {
    const start = this.requireStart(node);
    const name = (node.name ?? '').toLowerCase();
    const params = node.params ?? '';
    const paramsStart = Math.max(start + 1 + name.length, this.source.indexOf(params, start + 1 + name.length));
    const maskedParams = maskPreprocessorSyntax(params);
    const prelude = this.parseAtRulePrelude(start, name, maskedParams, paramsStart);
    const children: DocumentNode[] = [];
    // An at-rule does not add a selector nesting level: `&` directly inside
    // `@media` is still a top-level `&` of the component.
    this.appendNodes(node.nodes ?? [], children, {
      componentRoot: state.componentRoot,
      depth: state.depth + 1,
    });

    return {
      cssNode: node as unknown as CssAtrule,
      each: (callback) => {
        eachNodes(children, callback);
      },
      name,
      ...(node.nodes == null ? {} : { nodes: children }),
      prelude,
      source: this.source,
      startOffset: start,
      type: 'atrule',
      walkDecls: (callback) => {
        walkWrappedDeclarations(children, callback);
      },
    };
  }

  private wrapDeclaration(node: PostCssNodeLike): Declaration | null {
    const start = this.requireStart(node);
    const rawProp = node.prop ?? '';
    if (
      rawProp === '' ||
      rawProp.startsWith('$') ||
      rawProp.startsWith('@') ||
      rawProp.startsWith('...') ||
      rawProp.includes('${') ||
      rawProp.includes('#{')
    ) {
      // Variables, spreads and interpolated property names cannot be resolved
      // statically.
      debug('skipping non-static declaration %j at offset %d', rawProp, start);
      return null;
    }

    const prop = rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase();
    const rawValue = node.value ?? '';
    const between = typeof node.raws?.['between'] === 'string' ? node.raws['between'] : null;
    let valueStart: number;
    if (between != null) {
      valueStart = start + rawProp.length + between.length;
    } else {
      const colon = this.source.indexOf(':', start + rawProp.length);
      valueStart = colon === -1 ? start + rawProp.length : colon + 1;
      while (/\s/.test(this.source[valueStart] ?? '')) {
        valueStart += 1;
      }
    }
    const valueEnd = valueStart + rawValue.length;
    const value = maskPreprocessorSyntax(rawValue);

    let important: Declaration['important'];
    if (node.important === true) {
      const rawImportant = typeof node.raws?.['important'] === 'string' ? node.raws['important'] : ' !important';
      const trimmed = rawImportant.trim();
      const importantStart = valueEnd + (rawImportant.length - rawImportant.trimStart().length);
      important = {
        endIndex: importantStart - start + trimmed.length,
        index: importantStart - start,
      };
    }

    return {
      cssNode: node as unknown as CssDeclaration,
      important,
      prop,
      source: this.source,
      startOffset: start,
      type: 'decl',
      value,
      valueNode: this.rawNode(value, valueStart, valueEnd),
      valueStartIndex: valueStart - start,
    };
  }

  private wrapRule(node: PostCssNodeLike, state: WrapState): Rule {
    const start = this.requireStart(node);
    const selector = maskPreprocessorSyntax(node.selector ?? '');
    const prelude = this.parseSelectorPrelude(selector, start);
    const children: DocumentNode[] = [];
    // Stay in the component/preprocessor context: nested rules are still
    // expanded by the same toolchain.
    this.appendNodes(node.nodes ?? [], children, {
      componentRoot: state.componentRoot,
      depth: state.depth + 1,
    });

    return {
      cssNode: node as unknown as CssRule,
      ...(this.preprocessor || (this.cssInJs && state.componentRoot) ? { expandsNesting: true } : {}),
      each: (callback) => {
        eachNodes(children, callback);
      },
      nodes: children,
      prelude,
      selector,
      source: this.source,
      startOffset: start,
      type: 'rule',
    };
  }

  private objectDeclaration(entry: CssObjectDeclaration): Declaration {
    const { keyEnd, keyStart, prop, value, valueEnd, valueStart } = entry;

    let declarationValue = value;
    let declarationValueEnd = valueEnd;
    let important: Declaration['important'];
    const importantMatch = /!important\s*$/i.exec(value);
    if (importantMatch != null) {
      const bang = importantMatch.index;
      declarationValue = value.slice(0, bang).trimEnd();
      declarationValueEnd = valueStart + declarationValue.length;
      important = {
        endIndex: valueStart + bang + '!important'.length - keyStart,
        index: valueStart + bang - keyStart,
      };
    }

    return {
      cssNode: { type: 'Declaration' } as unknown as CssDeclaration,
      important,
      prop,
      propEndIndex: keyEnd - keyStart,
      source: this.source,
      startOffset: keyStart,
      type: 'decl',
      value: declarationValue,
      valueNode: this.rawNode(declarationValue, valueStart, declarationValueEnd),
      valueStartIndex: valueStart - keyStart,
    };
  }

  private objectRule(entry: CssObjectRule, state: WrapState): Rule {
    const { children: entries, selector, selectorEnd, selectorStart } = entry;
    const children: DocumentNode[] = [];
    for (const child of entries) {
      this.appendObjectEntry(child, children, state.depth + 1, state.componentRoot);
    }

    return {
      cssNode: { type: 'Rule' } as unknown as CssRule,
      ...(this.preprocessor || (this.cssInJs && state.componentRoot) ? { expandsNesting: true } : {}),
      each: (callback) => {
        eachNodes(children, callback);
      },
      nodes: children,
      prelude: this.rawNode(selector, selectorStart, selectorEnd),
      selector,
      source: this.source,
      startOffset: selectorStart,
      type: 'rule',
    };
  }

  private objectAtRule(entry: CssObjectAtRule, state: WrapState): AtRule {
    const { children: entries, name, params, paramsStart, start } = entry;
    const children: DocumentNode[] = [];
    for (const child of entries) {
      this.appendObjectEntry(child, children, state.depth + 1, state.componentRoot);
    }
    const maskedParams = maskPreprocessorSyntax(params);
    const prelude = this.parseAtRulePrelude(start, name, maskedParams, paramsStart);

    return {
      cssNode: { type: 'Atrule' } as unknown as CssAtrule,
      each: (callback) => {
        eachNodes(children, callback);
      },
      name,
      nodes: children,
      prelude,
      source: this.source,
      startOffset: start,
      type: 'atrule',
      walkDecls: (callback) => {
        walkWrappedDeclarations(children, callback);
      },
    };
  }

  private appendObjectEntry(
    entry: CssObjectEntry,
    target: DocumentNode[],
    depth: number,
    componentRoot: boolean,
  ): void {
    assertNestingDepth(depth, 'stylesheet');
    const state: WrapState = { componentRoot, depth };
    switch (entry.type) {
      case 'atrule': {
        target.push(this.objectAtRule(entry, state));
        break;
      }
      case 'decl': {
        target.push(this.objectDeclaration(entry));
        break;
      }
      case 'rule': {
        target.push(this.objectRule(entry, state));
        break;
      }
    }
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
    const start = this.offsetOf(root.source?.start);

    if (typeof raws['codeBefore'] === 'string') {
      ranges.push({ end: start, start: start - raws['codeBefore'].length });
    }
    if (typeof raws['codeAfter'] === 'string') {
      const end =
        typeof raws['styledSyntaxRangeEnd'] === 'number'
          ? raws['styledSyntaxRangeEnd']
          : this.offsetOf(root.source?.end);
      ranges.push({ end: this.source.length, start: end });
    }

    return ranges;
  }

  wrapRoot(root: PostCssRootLike): Root {
    const children: DocumentNode[] = [];
    // stylelint may hand over the component root itself, not the document
    // that contains it.
    this.appendNodes(root.nodes ?? [], children, { componentRoot: isStyledComponentRoot(root), depth: 0 });

    // A document (rather than a single root) is the whole embedded-style
    // container, so object notation can be analysed even when the caller did
    // not pass `cssInJs`.
    if (this.cssInJs || root.type === 'document') {
      const ranges = this.objectRanges(root);
      for (const entry of extractCssObjectEntries(this.source)) {
        const start =
          entry.type === 'decl' ? entry.keyStart : entry.type === 'rule' ? entry.selectorStart : entry.start;
        if (!ranges.some((range) => start >= range.start && start < range.end)) {
          continue;
        }
        this.appendObjectEntry(entry, children, 1, true);
      }
    }

    return {
      each: (callback) => {
        eachNodes(children, callback);
      },
      nodes: children,
      startOffset: 0,
      type: 'root',
    };
  }
}

export function createPostCssDocumentView(
  source: string,
  ast: PostCssRootLike,
  options: { cssInJs?: boolean | undefined; preprocessor?: boolean | undefined } = {},
): PostCssDocumentView {
  return new PostCssDocumentView(source, ast, options);
}
