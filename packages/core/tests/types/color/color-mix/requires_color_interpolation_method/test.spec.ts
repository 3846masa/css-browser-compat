/* eslint-disable sort/object-properties */
import { stripIndent } from 'common-tags';

import { getTestRule } from '~/test_utils';

const testRule = getTestRule();

testRule({
  config: [
    true,
    {
      allow: {
        features: ['types.color.color-mix', 'types.color.named-color'],
      },
      browserslist: 'chrome 144',
    },
  ],
  accept: [
    {
      code: stripIndent`
        #id {
          color: color-mix(in srgb, red, blue);
        }
      `,
    },
    {
      code: stripIndent`
        #id {
          color: color-mix(red, blue);
        }
      `,
    },
  ],
});
