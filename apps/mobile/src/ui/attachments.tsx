import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { useRemote } from "../model/remote";
import { IconButton, Spinner } from "./controls";
import { Icon } from "./icon";
import { Txt } from "./text";

type Where = {
  readonly environmentKey: string;
  readonly missionId: string | null;
  readonly threadId: string;
};

export function ImageViewer({
  uri,
  title,
  onClose,
}: {
  readonly uri: string | null;
  readonly title: string;
  readonly onClose: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={uri !== null} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.viewerBar}>
          <Txt variant="label" numberOfLines={1} style={styles.fill}>
            {title}
          </Txt>
          <IconButton icon="close" label="Close" tone="filled" onPress={onClose} />
        </View>
        {uri ? (
          <Image
            source={{ uri }}
            style={styles.fill}
            contentFit="contain"
            accessibilityLabel={title}
          />
        ) : null}
      </View>
    </Modal>
  );
}

function Picture({
  attachment,
  large = false,
  ...where
}: Where & { readonly attachment: MessageAttachment; readonly large?: boolean }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const content = useRemote(
    where.environmentKey,
    {
      type: "attachment-content",
      missionId: where.missionId,
      threadId: where.threadId,
      attachmentId: attachment.id,
    },
    "attachment-content",
    { timeoutMs: 60_000 },
  );

  const uri = content.value ? `data:${attachment.mediaType};base64,${content.value.data}` : null;

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Open ${attachment.name}`}
        disabled={!uri}
        onPress={() => setOpen(true)}
        style={large ? styles.picture : styles.thumb}
      >
        {uri ? (
          <Image source={{ uri }} style={styles.fill} contentFit={large ? "contain" : "cover"} />
        ) : content.error ? (
          <Icon icon="missing-source" tone="mutedForeground" />
        ) : (
          <Spinner />
        )}
      </Pressable>
      <ImageViewer uri={open ? uri : null} title={attachment.name} onClose={() => setOpen(false)} />
    </>
  );
}

export function AttachmentChips({
  attachments,
  ...where
}: Where & { readonly attachments: ReadonlyArray<MessageAttachment> }) {
  const styles = useStyles();

  return (
    <View style={styles.chips}>
      {attachments.map((attachment) =>
        attachment.mediaType.startsWith("image/") ? (
          <Picture key={attachment.id} attachment={attachment} {...where} />
        ) : (
          <View key={attachment.id} style={styles.chip}>
            <Icon icon="file" size={18} tone="mutedForeground" />
            <View style={styles.shrink}>
              <Txt variant="caption" numberOfLines={1}>
                {attachment.name}
              </Txt>
              <Txt variant="caption" tone="mutedForeground">
                {formatByteSize(attachment.size)}
              </Txt>
            </View>
          </View>
        ),
      )}
    </View>
  );
}

export function ResponseImages({
  images,
  ...where
}: Where & { readonly images: ReadonlyArray<MessageImage> }) {
  const styles = useStyles();

  return (
    <View style={styles.images}>
      {images.map(({ attachment }) => (
        <Picture key={attachment.id} attachment={attachment} large {...where} />
      ))}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    shrink: { flexShrink: 1 },
    chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 },
    chip: {
      maxWidth: 220,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    thumb: {
      width: 84,
      height: 84,
      borderRadius: 14,
      overflow: "hidden",
      justifyContent: "center",
      alignItems: "stretch",
      backgroundColor: colors.active,
    },
    picture: {
      height: 220,
      borderRadius: 16,
      overflow: "hidden",
      justifyContent: "center",
      alignItems: "stretch",
      backgroundColor: colors.active,
    },
    images: { gap: 8, paddingTop: 8 },
    viewer: { flex: 1, backgroundColor: colors.background },
    viewerBar: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8 },
  }),
);
