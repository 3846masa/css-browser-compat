import type { Document, Root } from 'postcss';

export type PostcssRootLike = Document | Root;

type InputWithDocument = {
  css: string;
  document?: string;
};

/**
 * The full source text a PostCSS Root points into.
 *
 * Custom syntaxes (postcss-styled-syntax, postcss-html) keep the extracted CSS
 * fragment in `input.css` and the original file in `input.document`, while node
 * offsets point into the document.
 */
export function readSource(root: PostcssRootLike): string {
  const input = root.source?.input as InputWithDocument | undefined;
  return input?.document ?? input?.css ?? root.toString();
}

/** Flatten a PostCSS Document into the Roots it contains. */
export function readRoots(root: PostcssRootLike): Root[] {
  const isDocument = (root as { type: string }).type === 'document';
  return isDocument ? (root as Document).nodes : [root as Root];
}
