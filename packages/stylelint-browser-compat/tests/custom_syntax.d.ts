// These custom syntaxes ship no type declarations.
declare module 'postcss-less' {
  import type { Syntax } from 'postcss';

  const syntax: Syntax;
  export default syntax;
}

declare module 'postcss-styled-syntax' {
  import type { Document, Syntax } from 'postcss';

  const syntax: Syntax & { parse: (css: string, opts?: Record<string, unknown>) => Document };
  export default syntax;
}

declare module 'sugarss' {
  import type { Syntax } from 'postcss';

  const syntax: Syntax;
  export default syntax;
}
