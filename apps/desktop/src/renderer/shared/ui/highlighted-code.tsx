import {
  getHighlighterIfLoaded,
  getSharedHighlighter,
  type ThemedToken,
  type ThemesType,
} from "@pierre/diffs";
import { type CSSProperties, Fragment, useEffect, useMemo, useState } from "react";

const themes: ThemesType = { light: "pierre-light", dark: "pierre-dark" };
const maxHighlightLength = 100_000;
const plainLanguages = new Set(["", "text", "txt", "plain", "plaintext"]);
const unavailableLanguages = new Set<string>();

function tokenize(code: string, language: string): ThemedToken[][] | null {
  const highlighter = getHighlighterIfLoaded({ theme: themes, lang: language });

  if (!highlighter) return null;

  try {
    return highlighter.codeToTokens(code, { lang: language, themes, defaultColor: false }).tokens;
  } catch {
    unavailableLanguages.add(language);

    return null;
  }
}

export function HighlightedCode({ code, language }: { code: string; language: string }) {
  const lang = language.toLowerCase();
  const highlightable =
    !plainLanguages.has(lang) &&
    !unavailableLanguages.has(lang) &&
    code.length <= maxHighlightLength;

  const [loaded, setLoaded] = useState(0);
  const tokens = useMemo(
    () => (highlightable ? tokenize(code, lang) : null),
    [code, lang, highlightable, loaded],
  );

  const pending = highlightable && tokens === null;

  useEffect(() => {
    if (!pending) return;
    let current = true;

    getSharedHighlighter({ themes: [themes.light, themes.dark], langs: [lang] }).then(
      () => {
        if (current) setLoaded((count) => count + 1);
      },
      () => {
        unavailableLanguages.add(lang);

        if (current) setLoaded((count) => count + 1);
      },
    );

    return () => {
      current = false;
    };
  }, [pending, lang]);

  if (!tokens) return <code>{code}</code>;

  return (
    <code
      data-language={lang}
      className="[&_span]:text-(--shiki-light) dark:[&_span]:text-(--shiki-dark)"
    >
      {tokens.map((line, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines have no identity beyond their position.
        <Fragment key={index}>
          {index > 0 && "\n"}
          {line.map((token) => (
            <span
              key={token.offset}
              style={
                {
                  "--shiki-light": token.htmlStyle?.["--shiki-light"],
                  "--shiki-dark": token.htmlStyle?.["--shiki-dark"],
                } as CSSProperties // SAFETY: CSSProperties omits custom properties.
              }
            >
              {token.content}
            </span>
          ))}
        </Fragment>
      ))}
    </code>
  );
}
