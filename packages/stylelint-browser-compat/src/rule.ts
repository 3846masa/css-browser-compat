import { CompatError, lint, messages, validateOptions } from '@3846masa/css-browser-compat';
import type { StyleSheetLike } from '@3846masa/css-browser-compat';
import { convertFromStylelint } from '@3846masa/postcss-to-csstree';
import * as csstree from '@eslint/css-tree';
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
    // that same text. Custom syntaxes keep the full file in `input.document`.
    const input = postcssRoot.source?.input;
    const originalCode = (input as { document?: string } | undefined)?.document ?? input?.css ?? postcssRoot.toString();
    const filename = postcssRoot.source?.input.file;

    try {
      // Plain CSS keeps the direct @eslint/css-tree path. Dialects and
      // CSS-in-JS are converted from the PostCSS AST stylelint already built.
      const converted = convertFromStylelint(postcssRoot, postcssResult);
      const code = converted?.code ?? originalCode;
      const ast =
        converted?.ast ??
        // Recover from constructs CSSTree does not know instead of failing.
        (csstree.parse(code, { onParseError: () => {}, positions: true }) as StyleSheetLike);

      const diagnostics = lint(code, ast, parseOptionsResult.data, filename == null ? {} : { filename });

      for (const diagnostic of diagnostics) {
        stylelint.utils.report({
          endIndex: diagnostic.end,
          index: diagnostic.start,
          message: diagnostic.message,
          node: postcssRoot,
          result: postcssResult,
          ruleName,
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
