import { CompatError, messages, validateOptions } from '@3846masa/css-browser-compat';
import stylelint from 'stylelint';
import type { Rule, RuleMeta } from 'stylelint';

import { lintPostcssRoot } from './postcss';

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
    // the PostCSS tree it already parsed with the configured custom syntax.
    const filename = postcssRoot.source?.input.file;

    try {
      const diagnostics = lintPostcssRoot(postcssRoot, parseOptionsResult.data, filename);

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
