import postcss from 'postcss';
import type { Document, ProcessOptions } from 'postcss';
import styledSyntax from 'postcss-styled-syntax';

const OBJECT_ONLY = Symbol('css-browser-compat.object-only-root');
type MarkedRoot = postcss.Root & { [OBJECT_ONLY]?: boolean };

/**
 * postcss-styled-syntax only creates roots for template literals. For a file
 * with nothing but object notation, add one empty root spanning the source so
 * stylelint calls the rule and the object scanner has something to visit.
 */
function parse(css: string | { toString(): string }, opts: ProcessOptions = {}): Document {
  const code = css.toString();
  const document = styledSyntax.parse(code, opts) as Document;
  if (document.nodes.length > 0) {
    return document;
  }

  const root = postcss.root() as MarkedRoot;
  root[OBJECT_ONLY] = true;
  root.source = {
    input: document.source?.input ?? new postcss.Input(code, opts),
    start: { column: 1, line: 1, offset: 0 },
  };
  // `codeAfter` from offset 0 covers the complete file for the object scanner.
  root.raws = { codeAfter: code, isRuleLike: true, styledSyntaxRangeEnd: 0 };
  document.append(root);
  return document;
}

function stringify(node: postcss.AnyNode, builder: postcss.Builder): void {
  if ((node as MarkedRoot)[OBJECT_ONLY] !== true && typeof styledSyntax.stringify === 'function') {
    styledSyntax.stringify(node, builder);
  }
}

/** PostCSS syntax for CSS-in-JS: template literals and object-only files. */
export const cssInJsSyntax = { parse, stringify } satisfies postcss.Syntax;
