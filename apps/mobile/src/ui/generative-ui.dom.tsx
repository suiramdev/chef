"use dom";

import "@openuidev/react-ui/components.css";
import { BuiltinActionType, Renderer, type ActionEvent } from "@openuidev/react-lang";
import {
  defaultDarkTheme,
  defaultLightTheme,
  openuiLibrary,
  ThemeProvider,
} from "@openuidev/react-ui";
import { useCallback, useEffect, useRef } from "react";

if (Reflect.has(globalThis, "ReactNativeWebView")) {
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "img-src data: blob:; media-src data: blob:";
  document.head.append(policy);
}

const emptyJson: ReadonlySet<string | undefined> = new Set([undefined, "null", "{}", "[]"]);

const jsonBlock = (label: string, json: string | undefined) =>
  emptyJson.has(json) ? [] : [`${label}:\n\`\`\`json\n${json}\n\`\`\``];

const promptOf = (event: ActionEvent) =>
  [
    event.humanFriendlyMessage.trim() || "Continue",
    ...jsonBlock("Context", JSON.stringify(event.params["context"], null, 2)),
    ...jsonBlock("Form values", JSON.stringify(event.formState, null, 2)),
  ].join("\n\n");

export default function GenerativeUiDom({
  program,
  streaming,
  dark,
  background,
  onPrompt,
  onOpenUrl,
  onHeight,
}: {
  readonly program: string;
  readonly streaming: boolean;
  readonly dark: boolean;
  readonly background: string;
  readonly onPrompt: (prompt: string) => Promise<void>;
  readonly onOpenUrl: (url: string) => Promise<void>;
  readonly onHeight: (height: number) => Promise<void>;
  readonly dom?: import("expo/dom").DOMProps;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current;

    if (!element) return;

    const observer = new ResizeObserver(() => void onHeight(element.offsetHeight));
    observer.observe(element);

    return () => observer.disconnect();
  }, [onHeight]);

  const act = useCallback(
    (event: ActionEvent) => {
      const url = event.params["url"];

      if (event.type === BuiltinActionType.OpenUrl && /^(https?:|mailto:)/i.test(String(url)))
        void onOpenUrl(String(url));
      else if (event.type === BuiltinActionType.ContinueConversation)
        void onPrompt(promptOf(event));
    },
    [onOpenUrl, onPrompt],
  );

  return (
    <div ref={box} style={{ background, padding: 12 }}>
      <ThemeProvider
        mode={dark ? "dark" : "light"}
        lightTheme={defaultLightTheme}
        darkTheme={defaultDarkTheme}
      >
        <Renderer
          library={openuiLibrary}
          response={program}
          isStreaming={streaming}
          onAction={act}
        />
      </ThemeProvider>
    </div>
  );
}
