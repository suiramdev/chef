import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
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
import { interfaceSource } from "../lib/interface-source";
import { chefOpenuiLibrary } from "../lib/openui-library";
import { chefDarkTheme, chefLightTheme } from "../lib/openui-theme";
import { uiActionPrompt } from "../lib/ui-action";

const isOpenableUrl = Schema.is(Schema.String.check(Schema.isPattern(/^(https?:|mailto:)/i)));

// SAFETY: a streaming program reports errors on every chunk, and the daemon validates the finished one; one that still renders nothing falls back to its source.
const ignoreErrors = () => {};

export interface GenerativeUiProps {
  title: string;
  program: string;
  streaming: boolean;
  onPrompt?: (prompt: string) => void;
}

export const GenerativeUi = memo(function GenerativeUi({
  title,
  program,
  streaming,
  onPrompt,
}: GenerativeUiProps) {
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

  if (!streaming && !renderable) return <ResponseMarkdown text={interfaceSource(program)} />;

  return (
    <section aria-label={title || "Interface"} aria-busy={streaming} className="min-w-0">
      {streaming && !renderable && <ThinkingShimmer>Building interface…</ThinkingShimmer>}
      <ThemeProvider
        mode={resolvedTheme === "dark" ? "dark" : "light"}
        lightTheme={chefLightTheme}
        darkTheme={chefDarkTheme}
      >
        <Renderer
          library={chefOpenuiLibrary}
          response={program}
          isStreaming={streaming}
          onAction={act}
          onParseResult={parsed}
          onError={ignoreErrors}
        />
      </ThemeProvider>
    </section>
  );
});
