import {
  BuiltinActionType,
  Renderer,
  type ActionEvent,
  type ParseResult,
} from "@openuidev/react-lang";
import { ThemeProvider } from "@openuidev/react-ui";
import { Schema } from "effect";
import { useTheme } from "next-themes";
import { memo, useCallback, useState } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { chefOpenuiLibrary } from "../lib/openui-library";
import { chefDarkTheme, chefLightTheme } from "../lib/openui-theme";
import { uiSource } from "../lib/reply-segments";
import { uiActionPrompt } from "../lib/ui-action";

const isOpenableUrl = Schema.is(Schema.String.check(Schema.isPattern(/^(https?:|mailto:)/i)));

// SAFETY: a partial program reports errors on every streamed chunk; a program that never renders falls back to its source instead.
const ignoreErrors = () => {};

export const GenerativeUi = memo(function GenerativeUi({
  code,
  streaming,
  onPrompt,
}: {
  code: string;
  streaming: boolean;
  onPrompt?: (prompt: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [renderable, setRenderable] = useState(true);

  const parsed = useCallback((result: ParseResult | null) => {
    setRenderable(Boolean(result?.root ?? result?.rootExpression));
  }, []);

  const act = useCallback(
    (event: ActionEvent) => {
      const url = event.params["url"];

      // SAFETY: links leave Chef only through the main process's window-open handler, which opens http(s) and mailto URLs in the user's browser and denies everything else.
      if (event.type === BuiltinActionType.OpenUrl && isOpenableUrl(url))
        window.open(url, "_blank", "noopener,noreferrer");
      else if (event.type === BuiltinActionType.ContinueConversation)
        onPrompt?.(uiActionPrompt(event));
    },
    [onPrompt],
  );

  if (!streaming && !renderable) return <ResponseMarkdown text={uiSource(code)} />;

  return (
    <section aria-label="Generated interface" className="my-3 min-w-0 first:mt-0 last:mb-0">
      <ThemeProvider
        mode={resolvedTheme === "dark" ? "dark" : "light"}
        lightTheme={chefLightTheme}
        darkTheme={chefDarkTheme}
      >
        <Renderer
          library={chefOpenuiLibrary}
          response={code}
          isStreaming={streaming}
          onAction={act}
          onParseResult={parsed}
          onError={ignoreErrors}
        />
      </ThemeProvider>
    </section>
  );
});
