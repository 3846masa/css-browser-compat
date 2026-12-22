export { createLocator, lint } from '~/core';
export type { LintContext, Locator, Position, StyleSheetLike } from '~/core';
export { lintCssObject, stringifyCssObject } from '~/css_object';
export type { CssObject, CssObjectLintResult, CssObjectValue } from '~/css_object';
export { CompatError } from '~/errors';
export type { CompatErrorCode } from '~/errors';
export { messages } from '~/messages';

export { ruleOptionsJsonSchema, validateOptions } from '~/options';
export type { Options } from '~/options';
export type { Diagnostic } from '~/types';
