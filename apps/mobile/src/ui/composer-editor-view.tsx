import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Txt } from "./text";

export function ComposerEditorView({
  placeholder,
  waiting,
  children,
}: {
  readonly placeholder: string;
  readonly waiting: boolean;
  readonly children: ReactNode;
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      {waiting ? (
        <Txt tone="mutedForeground" numberOfLines={1} style={styles.waiting}>
          {placeholder}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: { position: "absolute", top: 13, left: 48, right: 48 },
});
