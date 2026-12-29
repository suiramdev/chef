import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { fonts } from "../lib/theme";
import { Txt } from "./text";

export function MentionedTextView({ children }: { readonly children: ReactNode }) {
  return <Txt>{children}</Txt>;
}

export function MentionView({
  label,
  media,
  skill = false,
}: {
  readonly label: string;
  readonly media?: ReactNode;
  readonly skill?: boolean;
}) {
  return (
    <Txt style={styles.mention}>
      {media ? <View style={styles.media}>{media}</View> : null}
      {label}
      {skill ? <Txt> skill</Txt> : null}
    </Txt>
  );
}

export function MentionPortraitView({ picture }: { readonly picture: string }) {
  return <Image source={{ uri: picture }} style={styles.portrait} contentFit="cover" />;
}

export function MentionedAttachmentView({ children }: { readonly children: ReactNode }) {
  return <View style={styles.attachment}>{children}</View>;
}

const loweredToTextBaseline = (offset: number) =>
  Platform.OS === "web"
    ? ({ verticalAlign: "middle" } as const)
    : { transform: [{ translateY: offset }] };

const styles = StyleSheet.create({
  mention: { fontFamily: fonts.medium },
  media: { width: 21, height: 17, ...loweredToTextBaseline(2) },
  portrait: { width: 18, height: 18, borderRadius: 4 },
  attachment: loweredToTextBaseline(5),
});
