import type * as csstree from '@eslint/css-tree';

import type { ConvertOptions } from './convert';
import { convert } from './convert';
import type { PostcssRootLike } from './input';
import { readSource } from './input';

export type StylelintConversion = {
  ast: csstree.StyleSheet;
  code: string;
};

type StylelintResultLike = {
  stylelint?: { config?: { customSyntax?: unknown } };
};

/**
 * Convert a stylelint PostCSS Root for the stylelint adapter.
 *
 * Returns `null` for plain CSS so the caller keeps its direct CSSTree parse.
 * The AST and `code` are relative to the Root start, which is what stylelint's
 * `index`/`endIndex` reporting expects.
 */
export function convertFromStylelint(root: PostcssRootLike, result: unknown): StylelintConversion | null {
  const customSyntax = readCustomSyntax(result);
  if (!isCustomSyntaxRoot(root, customSyntax)) {
    return null;
  }

  const code = readSource(root);
  const rootStart = root.source?.start?.offset ?? 0;
  return {
    ast: convert(root, { ...readConvertOptions(customSyntax, root), origin: rootStart }),
    code: code.slice(rootStart),
  };
}

function readCustomSyntax(result: unknown): unknown {
  return (result as StylelintResultLike).stylelint?.config?.customSyntax;
}

function readConvertOptions(customSyntax: unknown, root: PostcssRootLike): ConvertOptions {
  return { nesting: usesNativeNesting(customSyntax, root) ? 'native' : 'reference' };
}

function isCustomSyntaxRoot(root: PostcssRootLike, customSyntax: unknown): boolean {
  if (customSyntax != null) {
    return true;
  }
  // stylelint calls a rule once per Root inside a Document; those roots start
  // after the first document offset or carry syntax-specific raws.
  if ((root.source?.start?.offset ?? 0) > 0) {
    return true;
  }
  if (hasCustomSyntaxRaws(root)) {
    return true;
  }
  return isNonCssFile(root.source?.input.file);
}

function hasCustomSyntaxRaws(root: PostcssRootLike): boolean {
  const raws = root.raws as Record<string, unknown>;
  return raws['codeBefore'] != null || raws['styledSyntaxRangeStart'] != null || raws['indent'] != null;
}

function isNonCssFile(filename: string | undefined): boolean {
  return /\.(?:astro|htm|html|js|jsx|less|sass|scss|sss|styl|svelte|ts|tsx|vue)$/i.test(filename ?? '');
}

/**
 * HTML-like syntaxes extract real CSS from <style> blocks, where `&` is native
 * nesting. CSS-in-JS and preprocessors use `&` as a parent reference.
 */
function usesNativeNesting(customSyntax: unknown, root: PostcssRootLike): boolean {
  if (isHtmlLikeSyntax(customSyntax)) {
    return true;
  }
  if (isHtmlFile(root.source?.input.file)) {
    return true;
  }
  const codeBefore = (root.raws as Record<string, unknown>)['codeBefore'];
  return typeof codeBefore === 'string' && codeBefore.includes('<style');
}

function isHtmlLikeSyntax(customSyntax: unknown): boolean {
  return /astro|html|svelte|vue/i.test(readSyntaxName(customSyntax));
}

function isHtmlFile(filename: string | undefined): boolean {
  return /\.(?:astro|htm|html|svelte|vue)$/i.test(filename ?? '');
}

function readSyntaxName(customSyntax: unknown): string {
  if (typeof customSyntax === 'string') {
    return customSyntax;
  }
  if (typeof customSyntax === 'function') {
    return customSyntax.name;
  }
  const name = (customSyntax as { name?: unknown } | null | undefined)?.name;
  return typeof name === 'string' ? name : '';
}
