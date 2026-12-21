/* eslint-disable sort/object-properties */
import { stripIndent } from 'common-tags';

import { messages } from '~/messages';
import { getTestRule } from '~/test_utils';

const testRule = getTestRule();

testRule({
  config: [
    true,
    {
      allow: {
        features: ['types.var'],
      },
      browserslist: 'chrome 158',
    },
  ],
  reject: [
    {
      code: stripIndent`
        #id { width: var(var(--name)); }
      `,
      line: 1,
      column: 18,
      endLine: 1,
      endColumn: 29,
      message: messages.rejected(
        'types.var.nested_references',
        'nested substitution function in the first argument of var()',
        'Chrome 158',
        'https://developer.mozilla.org/docs/Web/CSS/Reference/Values/var',
      ),
    },
  ],
});
