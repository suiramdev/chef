import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { type ReactNode, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { IconButton, Spinner } from "./controls";
import { Icon } from "./icon";
import { Txt } from "./text";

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

export function PictureView({
  name,
  uri,
  failed = false,
}: {
  readonly name: string;
  readonly uri: string | null;
  readonly failed?: boolean;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Open ${name}`}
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
      <ImageViewer uri={open ? uri : null} title={name} onClose={() => setOpen(false)} />
    </>
  );
}

export function AttachmentChipView({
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

export function ImageChipView({
  name,
  meta,
  uri,
  failed = false,
}: {
  readonly name: string;
  readonly meta?: string;
  readonly uri: string | null;
  readonly failed?: boolean;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AttachmentChipView
        name={name}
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
      <ImageViewer uri={open ? uri : null} title={name} onClose={() => setOpen(false)} />
    </>
  );
}

export function FileChipView({ name, meta }: { readonly name: string; readonly meta?: string }) {
  return (
    <AttachmentChipView
      name={name}
      meta={meta}
      media={<Icon icon="file" size={14} tone="mutedForeground" />}
    />
  );
}

export function PlayerView({ uri, title }: { readonly uri: string; readonly title: string }) {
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

export function RecordingChipView({
  name,
  meta,
  loading = false,
  onPlay,
}: {
  readonly name: string;
  readonly meta: string;
  readonly loading?: boolean;
  readonly onPlay: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.file}>
      <AttachmentChipView
        name={name}
        meta={meta}
        media={
          loading ? <Spinner size={12} /> : <Icon icon="play" size={14} tone="mutedForeground" />
        }
        action="Play"
        busy={loading}
        onPress={onPlay}
      />
    </View>
  );
}

export function EmbeddedFileView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.file}>{children}</View>;
}

export function AttachmentChipsView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.chips}>{children}</View>;
}

export function ResponseEmbedsView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.images}>{children}</View>;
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
