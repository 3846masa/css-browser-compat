import { CompatError, createLocator, lint, messages, validateOptions } from '@3846masa/css-browser-compat';
import stylelint from 'stylelint';
import type { Rule, RuleMeta } from 'stylelint';

export const ruleName = 'plugin/browser-compat';

export { messages };

export const meta: RuleMeta = {
  url: 'https://github.com/3846masa/css-browser-compat',
};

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
    // Vue/Svelte style blocks keep their own extension, so read `lang` from
    // the document. Core also detects preprocessors from the file extension.
    const styleLang = /<style[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(code)?.[1]?.toLowerCase();
    const preprocessor = styleLang != null && ['less', 'sass', 'scss', 'styl', 'stylus'].includes(styleLang);

    try {
      // Custom syntaxes (postcss-styled-syntax, postcss-html, ...) can embed
      // CSS in a JS/TS file. Core detects that from the filename and the AST.
      const diagnostics = lint(code, postcssRoot, parseOptionsResult.data, {
        ...(filename == null ? {} : { filename }),
        ...(preprocessor ? { preprocessor: true } : {}),
      });

      // Report explicit positions: custom syntaxes can put diagnostics
      // outside the root stylelint handed us (e.g. object-notation styles in
      // the JavaScript around a template literal).
      const locator = createLocator(code);
      for (const diagnostic of diagnostics) {
        const start = locator.toPosition(diagnostic.start);
        const end = locator.toPosition(diagnostic.end);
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
