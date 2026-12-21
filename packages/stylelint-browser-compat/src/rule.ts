import { CompatError, createLocator, lint, messages, validateOptions } from '@3846masa/css-browser-compat';
import stylelint from 'stylelint';
import type { Rule, RuleMeta } from 'stylelint';

import { adaptPostCssRoot, mapEnd, mapStart } from './postcss_adapter';

export const ruleName = 'plugin/browser-compat';

export { messages };

export const meta: RuleMeta = {
  url: 'https://github.com/3846masa/css-browser-compat',
};

const CSS_IN_JS_FILE = /\.[cm]?[jt]sx?$/;
const PREPROCESSOR_FILE = /\.(?:less|sass|scss|sss|styl|stylus)$/i;
const PREPROCESSOR_STYLE_LANG = new Set(['less', 'sass', 'scss', 'styl', 'stylus']);

const rule: Rule<boolean> = (enabled, passedOptions) => {
  return (postcssRoot, postcssResult) => {
    if (!enabled) {
      return;
    }

    const parseOptionsResult = validateOptions(passedOptions);

    const validOptions = stylelint.utils.validateOptions(postcssResult, ruleName, {
      actual: passedOptions,
      optional: true,
      possible: () => parseOptionsResult.success,
    });

    if (!validOptions || !parseOptionsResult.success) {
      return;
    }

    // stylelint computes positions from the original input text, so analyse
    // that same text. Custom syntaxes may slice `input.css` per embedded style
    // block; the enclosing document (or `input.document`) then holds the
    // complete file. Fall back to the current root when none is available.
    const input =
      postcssRoot.parent?.type === 'document' ? postcssRoot.parent.source?.input : postcssRoot.source?.input;
    const code = input?.document ?? input?.css ?? postcssRoot.toString();
    const filename = input?.file;
    const styleLang = /<style[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(code)?.[1]?.toLowerCase();
    const preprocessor =
      (filename != null && PREPROCESSOR_FILE.test(filename)) ||
      (styleLang != null && PREPROCESSOR_STYLE_LANG.has(styleLang));
    const cssInJs = filename != null && CSS_IN_JS_FILE.test(filename);

    try {
      // The adapter absorbs everything that is specific to PostCSS/custom
      // syntaxes: masking, preprocessor at-rules, object notation and the
      // position map. Core only receives a CSSTree stylesheet.
      const adapted = adaptPostCssRoot(code, postcssRoot, { cssInJs, preprocessor });
      const diagnostics = lint(adapted.code, adapted.ast, parseOptionsResult.data, {
        ...(filename == null ? {} : { filename }),
        suppressedFeatureIds: adapted.suppressedFeatureIds,
      });

      const locator = createLocator(code);
      for (const diagnostic of diagnostics) {
        const startOffset = mapStart(adapted.origins, diagnostic.start);
        const endOffset = Math.max(startOffset, mapEnd(adapted.origins, diagnostic.end));
        const start = locator.toPosition(startOffset);
        const end = locator.toPosition(endOffset);
        stylelint.utils.report({
          end: { column: end.column + 1, line: end.line },
          message: diagnostic.message,
          node: postcssRoot,
          result: postcssResult,
          ruleName,
          start: { column: start.column + 1, line: start.line },
        });
      }
    } catch (error) {
      // Expected, input-dependent errors become a file-level warning so one
      // file cannot abort the whole stylelint run.
      if (error instanceof CompatError) {
        postcssResult.warn(error.message, { node: postcssRoot, plugin: ruleName });
        return;
      }
      throw error;
    }
  };
};
rule.messages = messages;
rule.ruleName = ruleName;

export const plugin = stylelint.createPlugin(ruleName, rule);
