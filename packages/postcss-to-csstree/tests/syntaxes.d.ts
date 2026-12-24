declare module 'postcss-html' {
  import type { Parser, Root, Stringifier } from 'postcss';

  const html: { parse: Parser<Root>; stringify: Stringifier };
  export default html;
  export const parse: Parser<Root>;
  export const stringify: Stringifier;
}

declare module 'postcss-less' {
  import type { Syntax } from 'postcss';

  const syntax: Syntax;
  export default syntax;
}

declare module 'postcss-styled-syntax' {
  import type { Syntax } from 'postcss';

  const syntax: Syntax;
  export default syntax;
}

declare module 'sugarss' {
  import type { Syntax } from 'postcss';

  const syntax: Syntax;
  export default syntax;
}
