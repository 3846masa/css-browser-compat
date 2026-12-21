import postcss from 'postcss';
import type { Document, ProcessOptions } from 'postcss';
import styledSyntax from 'postcss-styled-syntax';

const OBJECT_ONLY_ROOT = Symbol('css-browser-compat.object-only-root');

type MarkedRoot = postcss.Root & { [OBJECT_ONLY_ROOT]?: boolean };

/**
 * postcss-styled-syntax only creates roots for template literals. When a file
 * contains nothing but object notation (`styled.div({...})`, `css({...})`),
 * stylelint would never call the rule. Add one empty root that spans the whole
 * source so the object scanner has something to visit.
 */
function appendObjectOnlyRoot(document: Document, code: string, options: ProcessOptions): void {
  if (document.nodes.length > 0) {
    return;
  }

  const root = postcss.root() as MarkedRoot;
  root[OBJECT_ONLY_ROOT] = true;
  root.source = {
    input: document.source?.input ?? new postcss.Input(code, options),
    start: { column: 1, line: 1, offset: 0 },
  };
  // The view reads object notation from the JavaScript around a root:
  // `codeAfter` from offset 0 covers the complete file.
  root.raws = { codeAfter: code, isRuleLike: true, styledSyntaxRangeEnd: 0 };
  document.append(root);
}

function parse(css: string | { toString(): string }, opts: ProcessOptions = {}): Document {
  const code = typeof css === 'string' ? css : css.toString();
  const document = styledSyntax.parse(code, opts) as Document;
  appendObjectOnlyRoot(document, code, opts);
  return document;
}

function stringify(node: postcss.AnyNode, builder: postcss.Builder): void {
  if ((node as MarkedRoot)[OBJECT_ONLY_ROOT] === true) {
    return;
  }
  if (typeof styledSyntax.stringify === 'function') {
    styledSyntax.stringify(node, builder);
  }
}

/**
 * PostCSS syntax for CSS-in-JS that covers template literals and object
 * notation. Pass it to stylelint's `customSyntax` option.
 */
export const cssInJsSyntax = { parse, stringify } satisfies postcss.Syntax;
