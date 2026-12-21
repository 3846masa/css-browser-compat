import path from 'node:path';

import type * as csstree from '@eslint/css-tree';
import browserslist from 'browserslist';

import { getCompatIdentifier } from '~/bcd';
import { setBounded } from '~/cache_utils';
import { collectFeatures } from '~/collect_features';
import { createDocumentView } from '~/document';
import { CompatError } from '~/errors';
import { flexValueOverrides } from '~/flex_value_overrides';
import { getPartialSupport, isSupported, isVersionSupported } from '~/is_supported';
import { messages } from '~/messages';
import { parseOptions } from '~/options';
import type { Options } from '~/options';
import { parseBrowsersListVersion } from '~/parse_browserslist_version';
import { createPostCssDocumentView, isPostCssRootLike } from '~/postcss_document';
import type { PostCssRootLike } from '~/postcss_document';
import type { Diagnostic, Feature, Target } from '~/types';

export type LintContext = {
  /**
   * Treat the document as CSS-in-JS source. `&` is then expanded by the
   * library and object-notation styles are also analysed.
   */
  cssInJs?: boolean;
  filename?: string;
  /**
   * Treat the document as a CSS preprocessor source (SCSS, Less, Sass,
   * SugarSS, ...). Control-flow at-rules are inlined, directive-only at-rules
   * are skipped and `&` is not reported as native nesting.
   */
  preprocessor?: boolean;
};

/**
 * The minimal shape core reads from an `@eslint/css-tree` stylesheet AST.
 * Adapters pass the AST they already have without depending on its full type.
 */
export type StyleSheetLike = {
  children: {
    forEach: (callback: (node: unknown) => void) => void;
  };
  loc?: { end: { offset: number }; start: { offset: number } } | null | undefined;
  type: 'StyleSheet';
};

export type Position = {
  column: number;
  line: number;
};

export type Locator = {
  toPosition: (offset: number) => Position;
};

export function createLocator(code: string): Locator {
  const lineStarts = [0];
  for (let index = 0; index < code.length; index += 1) {
    const char = code[index];
    if (char === '\n' || (char === '\r' && code[index + 1] !== '\n')) {
      lineStarts.push(index + 1);
    }
  }

  return {
    toPosition(offset: number): Position {
      const clamped = Math.max(0, Math.min(offset, code.length));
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
      const lineStart = lineStarts[low] as number;
      return { column: clamped - lineStart, line: low + 1 };
    },
  };
}

/**
 * Fall back to the closest ancestor entry when a sub-feature has no mdn_url.
 */
function findMdnUrl(featureId: string): string | undefined {
  const parts = featureId.split('.');
  for (let length = parts.length; length > 0; length -= 1) {
    const compat = getCompatIdentifier(parts.slice(0, length).join('.'));
    const url = compat?.__compat?.mdn_url;
    if (url != null) {
      return url;
    }
  }
  return;
}

function diagnoseFeature(feature: Feature, targets: Target[], options: Options): Diagnostic[] {
  const start = feature.node.startOffset + feature.index;
  const end = feature.node.startOffset + feature.endIndex;
  const compat = getCompatIdentifier(feature.id);

  if (compat?.__compat == null) {
    return [
      {
        end,
        featureId: feature.id,
        message: messages.featureIsNotInCompatData(feature.id),
        start,
      },
    ];
  }

  const { mdn_url: mdnUrl, support } = compat.__compat;

  if (!options.allow.prefix && feature.prefix != null) {
    return [
      {
        end,
        featureId: feature.id,
        message: messages.disallowPrefix(feature.name),
        start,
      },
    ];
  }

  const unsupportedTargets = targets.filter((target) => {
    const flexOverride = flexValueOverrides.get(feature.id);
    if (
      flexOverride != null &&
      feature.layoutContext != null &&
      feature.layoutContext !== 'grid' &&
      isVersionSupported(flexOverride, target)
    ) {
      return false;
    }
    return isSupported(support, target, { allow: options.allow }) === false;
  });

  if (unsupportedTargets.length === 0) {
    return [];
  }

  const formatTargets = (list: Target[]): string =>
    Array.from(new Map(list.map((target) => [target.target.name, target])).values())
      .map((target) => `${target.target.name} ${target.versionString}`)
      .join(', ');

  const partialTargets: Array<{ notes: string | undefined; target: Target }> = [];
  const rejectedTargets: Target[] = [];
  for (const target of unsupportedTargets) {
    const partial = getPartialSupport(support, target);
    const wouldBeSupported =
      partial != null &&
      isSupported(support, target, { allow: { ...options.allow, partialImplementation: true } }) === true;
    if (wouldBeSupported) {
      partialTargets.push({ notes: partial.notes, target });
    } else {
      rejectedTargets.push(target);
    }
  }

  if (rejectedTargets.length === 0) {
    const notes = [...new Set(partialTargets.map(({ notes }) => notes).filter((note) => note != null))].join(' ');
    return [
      {
        end,
        featureId: feature.id,
        message: messages.partiallySupported(
          feature.id,
          feature.name,
          formatTargets(partialTargets.map(({ target }) => target)),
          notes,
          mdnUrl ?? findMdnUrl(feature.id) ?? '',
        ),
        start,
      },
    ];
  }

  return [
    {
      end,
      featureId: feature.id,
      message: messages.rejected(
        feature.id,
        feature.name,
        formatTargets(unsupportedTargets),
        mdnUrl ?? findMdnUrl(feature.id) ?? '',
      ),
      start,
    },
  ];
}

const CSS_IN_JS_FILE = /\.[cm]?[jt]sx?$/;
const PREPROCESSOR_FILE = /\.(?:less|sass|scss|sss|styl|stylus)$/i;

const targetsCache = new Map<string, Target[]>();

function resolveTargets(options: Options, filename: string | undefined): Target[] {
  // Only cache explicit queries: when browserslist reads a config file, the
  // result can change while an editor session is running.
  const key =
    options.browserslist == null
      ? null
      : JSON.stringify([options.browserslist, filename == null ? null : path.dirname(filename)]);
  if (key != null) {
    const cached = targetsCache.get(key);
    if (cached != null) {
      return cached;
    }
  }

  let versions: string[];
  try {
    versions = browserslist(options.browserslist ?? null, { path: filename ?? false });
  } catch (error) {
    throw new CompatError('BROWSERSLIST', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const targets = parseBrowsersListVersion(versions);

  if (key != null) {
    setBounded(targetsCache, key, targets, 100);
  }

  return targets;
}

/**
 * Lint a stylesheet without depending on any specific linter.
 *
 * The AST may be a CSSTree stylesheet (from `@eslint/css-tree` / `@eslint/css`)
 * or a PostCSS root (from stylelint and its custom syntaxes). It must carry
 * source positions, and `code` must be the source text it was parsed from.
 */
export function lint(
  code: string,
  ast: PostCssRootLike | StyleSheetLike,
  rawOptions?: unknown,
  context: LintContext = {},
): Diagnostic[] {
  const usePostCss = isPostCssRootLike(ast);
  if (!usePostCss) {
    // Widen the literal type: callers can pass any object at runtime, and the
    // shape is validated here rather than trusted from the type.
    const stylesheet: { loc?: { end: { offset: number } } | null | undefined; type: string } = ast;
    if (stylesheet.type !== 'StyleSheet' || stylesheet.loc == null || stylesheet.loc.end.offset > code.length) {
      throw new CompatError(
        'INVALID_AST',
        'The stylesheet AST must be parsed from the given code with positions enabled (`positions: true`).',
      );
    }
  }

  // A PostCSS root carries the file it was parsed from; use it when the
  // caller did not pass a filename explicitly.
  let filename = context.filename;
  if (filename == null && isPostCssRootLike(ast)) {
    filename = ast.source?.input?.file;
  }

  const options = parseOptions(rawOptions);
  const targets = resolveTargets(options, filename);
  const mediaSupport = getCompatIdentifier('at-rules.media')?.__compat?.support;
  const hasCssTarget = targets.some((target) => {
    return mediaSupport == null ? target.target.mdn !== 'nodejs' : mediaSupport[target.target.mdn] != null;
  });
  if (targets.length === 0 || !hasCssTarget) {
    throw new CompatError(
      'NO_TARGETS',
      `No supported browser targets were resolved from the browserslist query ${JSON.stringify(options.browserslist ?? 'defaults')}.`,
    );
  }

  // Leave it unknown when neither the caller nor the filename says anything,
  // so the document view can detect a CSS-in-JS AST from its own markers.
  let cssInJs: boolean | undefined;
  if (context.cssInJs != null) {
    cssInJs = context.cssInJs;
  } else if (filename != null && CSS_IN_JS_FILE.test(filename)) {
    cssInJs = true;
  }

  let preprocessor: boolean | undefined;
  if (context.preprocessor != null) {
    preprocessor = context.preprocessor;
  } else if (filename != null && PREPROCESSOR_FILE.test(filename)) {
    preprocessor = true;
  }

  // The public types are structural; the internal views are written against
  // the node types of each supported AST.
  const root = isPostCssRootLike(ast)
    ? createPostCssDocumentView(code, ast, { cssInJs, preprocessor }).wrapRoot(ast)
    : createDocumentView(code).wrapRoot(ast as unknown as csstree.StyleSheet);

  const features = collectFeatures({
    container: root,
    ignoreFeatures: new Set(options.allow.features),
  });

  const seen = new Set<string>();
  const diagnostics = features
    .flatMap((feature) => diagnoseFeature(feature, targets, options))
    .filter((diagnostic) => {
      const key = JSON.stringify([diagnostic.start, diagnostic.end, diagnostic.featureId, diagnostic.message]);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

  return diagnostics.sort((a, b) => {
    return a.start - b.start || a.end - b.end || a.message.localeCompare(b.message);
  });
}
