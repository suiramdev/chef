import type { ThreadInterface } from "@chef/client-runtime/thread-projection";
import { openBrowserAsync } from "expo-web-browser";
import { memo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { themed, useTheme } from "../lib/theme";
import { Button } from "./controls";
import { domEngine } from "./dom-engine";
import GenerativeUiDom from "./generative-ui.dom";
import { Txt } from "./text";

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

  if (entry.status === "withdrawn")
    return (
      <Txt variant="small" tone="mutedForeground">
        {entry.title ? `“${entry.title}” couldn’t be shown.` : "This interface couldn’t be shown."}
      </Txt>
    );

  const tall = height > foldedHeight;

  return (
    <View style={styles.block}>
      <Txt variant="caption" tone="mutedForeground">
        {entry.title || "Interface"}
      </Txt>
      <View style={[styles.frame, { height: tall && !expanded ? foldedHeight : height }]}>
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
      </View>
      {tall ? (
        <Button
          label={expanded ? "Collapse" : "Expand"}
          size="sm"
          tone="ghost"
          onPress={() => setExpanded((open) => !open)}
          style={styles.toggle}
        />
      ) : null}
    </View>
  );
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    block: { gap: 6 },
    frame: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    fill: { flex: 1, backgroundColor: colors.card },
    toggle: { alignSelf: "flex-start" },
  }),
);
