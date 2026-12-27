export const ownAttribute = "data-plugin";

function splitSelectors(list: string): ReadonlyArray<{ text: string; pseudoElement: number }> {
  const selectors: { text: string; pseudoElement: number }[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  let pseudoElement = -1;

  const finish = (end: number) => {
    const text = list.slice(start, end);

    selectors.push({ text, pseudoElement: pseudoElement === -1 ? text.length : pseudoElement });
    start = end + 1;
    pseudoElement = -1;
  };

  for (let index = 0; index < list.length; index++) {
    const character = list[index]!;

    if (character === "\\") index++;
    else if (quote) quote = character === quote ? "" : quote;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") depth++;
    else if (character === ")" || character === "]") depth--;
    else if (depth > 0) continue;
    else if (character === ",") finish(index);
    else if (character === ":" && list[index + 1] === ":" && pseudoElement === -1)
      pseudoElement = index - start;
  }

  finish(list.length);

  return selectors;
}

export const ownSelectors = (list: string, pluginId: string): string =>
  splitSelectors(list)
    .map(({ text, pseudoElement }) => {
      const element = text.slice(0, pseudoElement).trimEnd();
      const any = element === "" || /[\s>+~]$/.test(text.slice(0, pseudoElement)) ? "*" : "";
      const before = any ? text.slice(0, pseudoElement) : element;

      return `${before}${any}:where([${ownAttribute}="${pluginId}"])${text.slice(pseudoElement)}`;
    })
    .join(",");

function renameAnimations(style: CSSStyleDeclaration, names: ReadonlyMap<string, string>): void {
  const used = style.getPropertyValue("animation-name");

  if (!used) return;

  style.setProperty(
    "animation-name",
    used
      .split(",")
      .map((name) => names.get(name.trim()) ?? name)
      .join(","),
    style.getPropertyPriority("animation-name"),
  );
}

function keepToOwn(
  rules: CSSRuleList,
  pluginId: string,
  animations: ReadonlyMap<string, string>,
): void {
  for (const rule of rules)
    if (rule instanceof CSSStyleRule) {
      rule.selectorText = ownSelectors(rule.selectorText, pluginId);
      renameAnimations(rule.style, animations);
      keepToOwn(rule.cssRules, pluginId, animations);
    } else if ("CSSNestedDeclarations" in globalThis && rule instanceof CSSNestedDeclarations)
      renameAnimations(rule.style, animations);
    else if (rule instanceof CSSKeyframesRule) rule.name = animations.get(rule.name) ?? rule.name;
    else if (
      rule instanceof CSSGroupingRule &&
      !("CSSScopeRule" in globalThis && rule instanceof CSSScopeRule)
    )
      keepToOwn(rule.cssRules, pluginId, animations);
    else
      throw new Error(
        `chef.styles can't keep ${rule.cssText.slice(0, 40)}… to the plug-in's own elements. Put it in chef.globalStyles.`,
      );
}

function animationNames(rules: CSSRuleList, pluginId: string): ReadonlyArray<[string, string]> {
  return [...rules].flatMap((rule): ReadonlyArray<[string, string]> => {
    if (rule instanceof CSSKeyframesRule) return [[rule.name, `${pluginId}--${rule.name}`]];

    return rule instanceof CSSGroupingRule ? animationNames(rule.cssRules, pluginId) : [];
  });
}

export function styleSheet(css: string, baseURL: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet({ baseURL });

  sheet.replaceSync(css);

  return sheet;
}

export function ownStyleSheet(css: string, baseURL: string, pluginId: string): CSSStyleSheet {
  const sheet = styleSheet(css, baseURL);

  keepToOwn(sheet.cssRules, pluginId, new Map(animationNames(sheet.cssRules, pluginId)));

  return sheet;
}

let applied: ReadonlySet<CSSStyleSheet> = new Set();

export function applyStyles(sheets: ReadonlyArray<CSSStyleSheet>): void {
  const others = document.adoptedStyleSheets.filter((sheet) => !applied.has(sheet));

  document.adoptedStyleSheets = [...others, ...sheets];
  applied = new Set(sheets);
}
