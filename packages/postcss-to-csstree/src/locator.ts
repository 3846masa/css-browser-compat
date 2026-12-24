import type * as csstree from '@eslint/css-tree';
import postcss from 'postcss';

export type Locator = (start: number, end: number) => csstree.CssLocationRange;

/**
 * Map absolute source offsets to CSSTree locations.
 *
 * `origin` is subtracted from every offset so adapters (stylelint) can report
 * relative to the PostCSS Root they received.
 */
export function createLocator(code: string, origin = 0): Locator {
  const input = new postcss.Input(code);
  const lastOffset = Math.max(0, code.length - origin);

  const toPoint = (offset: number): csstree.CssLocation => {
    const relativeOffset = Math.max(0, Math.min(offset - origin, lastOffset));
    const position = input.fromOffset(relativeOffset);
    return {
      column: position?.col ?? 1,
      line: position?.line ?? 1,
      offset: relativeOffset,
    };
  };

  return (start, end) => ({
    end: toPoint(Math.max(start, end)),
    source: '<unknown>',
    start: toPoint(start),
  });
}
