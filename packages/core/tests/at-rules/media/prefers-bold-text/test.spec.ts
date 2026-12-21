import { stripIndent } from 'common-tags';

import { messages } from '~/messages';
import { getTestRule } from '~/test_utils';

const testRule = getTestRule();

testRule({
  config: [true, { browserslist: 'firefox 130' }],
  reject: [
    {
      code: stripIndent`
        @media (prefers-bold-text) {
        }
      `,
      column: 9,
      endColumn: 26,
      endLine: 1,
      line: 1,
      message: messages.rejected(
        'at-rules.media.prefers-bold-text',
        '"prefers-bold-text" media feature',
        'Firefox 130',
        'https://developer.mozilla.org/docs/Web/CSS/Reference/At-rules/@media',
      ),
    },
  ],
});
