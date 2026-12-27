import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { MessageAttachment, MessageImage } from "@chef/domain";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { type ReactNode, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { playableUri } from "../model/playable";
import { messageOf, useRemote } from "../model/remote";
import { IconButton, Spinner } from "./controls";
import { Icon } from "./icon";
import { Txt } from "./text";
import { toastError } from "./toast";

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

function useAttachmentImage(attachment: MessageAttachment, where: Where) {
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

  return {
    uri: content.value ? `data:${attachment.mediaType};base64,${content.value.data}` : null,
    failed: content.error !== null,
  };
}

function Picture({ attachment, ...where }: Where & { readonly attachment: MessageAttachment }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const { uri, failed } = useAttachmentImage(attachment, where);

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Open ${attachment.name}`}
        disabled={!uri}
        onPress={() => setOpen(true)}
        style={styles.picture}
      >
        {uri ? (
          <Image source={{ uri }} style={styles.fill} contentFit="contain" />
        ) : failed ? (
          <Icon icon="missing-source" tone="mutedForeground" />
        ) : (
          <Spinner />
        )}
      </Pressable>
      <ImageViewer uri={open ? uri : null} title={attachment.name} onClose={() => setOpen(false)} />
    </>
  );
}

function Chip({
  name,
  meta,
  media,
  action,
  busy = false,
  onPress,
}: {
  readonly name: string;
  readonly meta?: string;
  readonly media: ReactNode;
  readonly action?: "Open image" | "Play";
  readonly busy?: boolean;
  readonly onPress?: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={action === "Play" ? "button" : onPress ? "imagebutton" : "text"}
      accessibilityLabel={onPress && action ? `${action} ${name}` : name}
      accessibilityState={{ busy }}
      disabled={!onPress || busy}
      hitSlop={10}
      onPress={onPress}
      style={styles.chip}
    >
      <View style={styles.media}>{media}</View>
      <Txt numberOfLines={1} style={styles.shrink}>
        {name}
      </Txt>
      {meta ? (
        <Txt variant="caption" tone="mutedForeground">
          {meta}
        </Txt>
      ) : null}
    </Pressable>
  );
}

function ImageChip({
  attachment,
  meta,
  ...where
}: Where & { readonly attachment: MessageAttachment; readonly meta?: string }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const { uri, failed } = useAttachmentImage(attachment, where);

  return (
    <>
      <Chip
        name={attachment.name}
        meta={meta}
        media={
          uri ? (
            <Image source={{ uri }} style={styles.thumb} contentFit="cover" />
          ) : failed ? (
            <Icon icon="add-image" size={14} tone="mutedForeground" />
          ) : (
            <Spinner size={12} />
          )
        }
        action="Open image"
        onPress={uri ? () => setOpen(true) : undefined}
      />
      <ImageViewer uri={open ? uri : null} title={attachment.name} onClose={() => setOpen(false)} />
    </>
  );
}

export function SentAttachment({
  attachment,
  inline = false,
  ...where
}: Where & { readonly attachment: MessageAttachment; readonly inline?: boolean }) {
  const meta = inline ? undefined : formatByteSize(attachment.size);

  return attachment.mediaType.startsWith("image/") ? (
    <ImageChip attachment={attachment} meta={meta} {...where} />
  ) : (
    <Chip
      name={attachment.name}
      meta={meta}
      media={<Icon icon="file" size={14} tone="mutedForeground" />}
    />
  );
}

function Player({ uri, title }: { readonly uri: string; readonly title: string }) {
  const styles = useStyles();
  const player = useVideoPlayer(uri, (created) => created.play());

  return (
    <VideoView
      player={player}
      style={styles.player}
      contentFit="contain"
      nativeControls
      accessibilityLabel={title}
    />
  );
}

function Recording({ attachment, ...where }: Where & { readonly attachment: MessageAttachment }) {
  const styles = useStyles();
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (uri) return <Player uri={uri} title={attachment.name} />;

  const open = async () => {
    setLoading(true);

    try {
      setUri(await playableUri(where.environmentKey, where.missionId, where.threadId, attachment));
    } catch (cause) {
      toastError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.file}>
      <Chip
        name={attachment.name}
        meta={formatByteSize(attachment.size)}
        media={
          loading ? <Spinner size={12} /> : <Icon icon="play" size={14} tone="mutedForeground" />
        }
        action="Play"
        busy={loading}
        onPress={() => void open()}
      />
    </View>
  );
}

function ResponseEmbed({
  attachment,
  ...where
}: Where & { readonly attachment: MessageAttachment }) {
  const styles = useStyles();

  if (attachment.mediaType.startsWith("image/"))
    return <Picture attachment={attachment} {...where} />;

  if (/^(?:video|audio)\//.test(attachment.mediaType))
    return <Recording attachment={attachment} {...where} />;

  return (
    <View style={styles.file}>
      <SentAttachment attachment={attachment} {...where} />
    </View>
  );
}

export function AttachmentChips({
  attachments,
  ...where
}: Where & { readonly attachments: ReadonlyArray<MessageAttachment> }) {
  const styles = useStyles();

  return (
    <View style={styles.chips}>
      {attachments.map((attachment) => (
        <SentAttachment key={attachment.id} attachment={attachment} {...where} />
      ))}
    </View>
  );
}

export function ResponseEmbeds({
  images,
  ...where
}: Where & { readonly images: ReadonlyArray<MessageImage> }) {
  const styles = useStyles();

  return (
    <View style={styles.images}>
      {images.map(({ attachment }) => (
        <ResponseEmbed key={attachment.id} attachment={attachment} {...where} />
      ))}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    shrink: { flexShrink: 1 },
    chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 6 },
    chip: {
      maxWidth: 250,
      minHeight: 24,
      paddingLeft: 2,
      paddingRight: 8,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: colors.background,
    },
    media: {
      width: 20,
      height: 20,
      borderRadius: 4,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.active,
    },
    thumb: { width: 20, height: 20 },
    picture: {
      height: 220,
      borderRadius: 16,
      overflow: "hidden",
      justifyContent: "center",
      alignItems: "stretch",
      backgroundColor: colors.active,
    },
    file: { flexDirection: "row" },
    player: {
      aspectRatio: 16 / 9,
      borderRadius: 16,
      overflow: "hidden",
      backgroundColor: colors.active,
    },
    images: { gap: 8, paddingTop: 8 },
    viewer: { flex: 1, backgroundColor: colors.background },
    viewerBar: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8 },
  }),
);
