/** One rule of the stylesheets a test has loaded: its media condition ('' outside one), selector and declarations. */
export interface LoadedRule {
  media: string;
  selector: string;
  style: CSSStyleDeclaration;
}

/**
 * Every rule whose selector names one of an element's classes, in the order the
 * browser reads them. A test gets the real styles of the `.css.ts` files that
 * its modules import, but of no other stylesheet. What applies to an element
 * is `getComputedStyle`'s answer; this shows what it leaves out: states, other
 * widths, and variables by their name.
 */
export function rulesOf(classes: string): LoadedRule[] {
  const named = new RegExp(`\\.(?:${classes.split(' ').join('|')})(?![\\w-])`);
  const walk = (rules: CSSRuleList, media: string): LoadedRule[] =>
    [...rules].flatMap((rule) => {
      if (rule instanceof CSSMediaRule) return walk(rule.cssRules, rule.conditionText);
      if (!(rule instanceof CSSStyleRule) || !named.test(rule.selectorText)) return [];
      return [{ media, selector: rule.selectorText, style: rule.style }];
    });
  return [...document.styleSheets].flatMap((sheet) => walk(sheet.cssRules, ''));
}
