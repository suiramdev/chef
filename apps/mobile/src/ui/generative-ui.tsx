import type { ThreadInterface } from "@chef/client-runtime/thread-projection";
import { openBrowserAsync } from "expo-web-browser";
import { memo, useState } from "react";
import { StyleSheet } from "react-native";

import { themed, useTheme } from "../lib/theme";
import { domEngine } from "./dom-engine";
import { GenerativeUiView, WithdrawnInterfaceView } from "./generative-ui-view";
import GenerativeUiDom from "./generative-ui.dom";

const foldedHeight = 420;

const openUrl = async (url: string) => {
  await openBrowserAsync(url);
};

export const GenerativeUi = memo(function GenerativeUi({
  entry,
  onPrompt,
}: {
  readonly entry: ThreadInterface;
  readonly onPrompt: (prompt: string) => void;
}) {
  const styles = useStyles();
  const { dark, colors } = useTheme();
  const [height, setHeight] = useState(180);
  const [expanded, setExpanded] = useState(false);

  if (entry.status === "withdrawn") return <WithdrawnInterfaceView title={entry.title} />;

  const tall = height > foldedHeight;

  return (
    <GenerativeUiView
      title={entry.title}
      height={tall && !expanded ? foldedHeight : height}
      tall={tall}
      expanded={expanded}
      onToggle={() => setExpanded((open) => !open)}
    >
      <GenerativeUiDom
        program={entry.program}
        streaming={entry.status === "streaming"}
        dark={dark}
        background={colors.card}
        onOpenUrl={openUrl}
        onPrompt={(prompt) => {
          onPrompt(prompt);

          return Promise.resolve();
        }}
        onHeight={(next) => {
          setHeight(Math.max(48, Math.ceil(next)));

          return Promise.resolve();
        }}
        dom={{ ...domEngine, scrollEnabled: tall && !expanded, style: styles.fill }}
      />
    </GenerativeUiView>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.card },
  }),
);
