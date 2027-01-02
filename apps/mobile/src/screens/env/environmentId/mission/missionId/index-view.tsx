import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../../../../lib/theme";
import { Button, IconButton } from "../../../../../ui/controls";
import { Banner, Empty, Loading } from "../../../../../ui/feedback";
import { SearchField } from "../../../../../ui/field";
import { Icon } from "../../../../../ui/icon";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { NavBar } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";

export function MissionBarView({
  title,
  subtitle,
  view,
  onDetails,
  onView,
  onMenu,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly view?: string;
  readonly onDetails?: () => void;
  readonly onView: () => void;
  readonly onMenu: () => void;
}) {
  const styles = useStyles();

  return (
    <NavBar
      title={title}
      subtitle={subtitle}
      onTitlePress={onDetails}
      actions={
        view ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View: ${view}`}
              accessibilityHint="Switches between the chat and the mission’s work"
              onPress={onView}
              style={({ pressed }) => [styles.view, pressed && styles.pressed]}
            >
              <View style={styles.viewPill}>
                <Txt variant="label" numberOfLines={1}>
                  {view}
                </Txt>
                <Icon icon="disclosure" size={14} tone="mutedForeground" />
              </View>
            </Pressable>
            <IconButton icon="more" label="Mission actions" onPress={onMenu} />
          </>
        ) : null
      }
    />
  );
}

export function FindBarView({
  query,
  onQuery,
  onClose,
}: {
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.find}>
      <View style={styles.fill}>
        <SearchField
          value={query}
          onChangeText={onQuery}
          placeholder="Find in conversation"
          autoFocus
        />
      </View>
      <IconButton icon="close" label="Close search" onPress={onClose} />
    </View>
  );
}

export function ConnectionBannerView({
  connecting,
  onRetry,
}: {
  readonly connecting: boolean;
  readonly onRetry?: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.banner}>
      <Banner
        icon="wifi-off"
        title={connecting ? "Reconnecting…" : "Connection lost"}
        detail="The agent keeps working. The app catches up when it reconnects."
        action={
          onRetry ? (
            <Button label="Retry" size="sm" tone="secondary" onPress={onRetry} />
          ) : undefined
        }
      />
    </View>
  );
}

export function MissingMissionView({
  reason,
  server = "",
  onRetry,
  onBack,
}: {
  readonly reason: "offline" | "connecting" | "not-found";
  readonly server?: string;
  readonly onRetry: () => void;
  readonly onBack: () => void;
}) {
  if (reason === "offline")
    return (
      <Empty
        icon="server-off"
        title={`${server} is offline`}
        detail="This mission shows up when it answers."
        action={<Button label="Try again" onPress={onRetry} />}
      />
    );

  if (reason === "connecting") return <Loading label={`Connecting to ${server}`} />;

  return (
    <Empty
      icon="chat"
      title="Mission not found"
      detail="It was deleted, or its server isn’t paired with this phone."
      action={<Button label="Back to missions" onPress={onBack} />}
    />
  );
}

export function MissionScreenView({
  bar,
  banner,
  sheets,
  children,
}: {
  readonly bar: ReactNode;
  readonly banner?: ReactNode;
  readonly sheets?: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {bar}
      {banner}
      <View style={styles.fill}>{children}</View>
      {sheets}
    </View>
  );
}

export function MissingMissionScreenView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return <View style={[styles.screen, { paddingTop: insets.top }]}>{children}</View>;
}

export function WorkspaceDetailsView({
  name,
  branch,
  worktree,
  into,
  path,
  onCopy,
}: {
  readonly name: string;
  readonly branch: string;
  readonly worktree: boolean;
  readonly into?: string | null;
  readonly path: string;
  readonly onCopy: () => void;
}) {
  return (
    <View>
      <SectionHeader title={name} />
      <Group>
        <Row
          icon="git-branch"
          title={branch}
          detail={worktree ? "Its own worktree" : "Existing checkout"}
        />
        {into ? <Row title="Into" value={into} /> : null}
        <Row icon="clipboard" title="Copy path" detail={path} detailLines={1} onPress={onCopy} />
      </Group>
    </View>
  );
}

export function MissionDetailsView({
  open,
  title,
  owner,
  model,
  number,
  parent,
  server,
  lastActivity,
  cost,
  watch,
  picker,
  onOwner,
  onCost,
  onWatch,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly owner?: string;
  readonly model: string;
  readonly number?: number;
  readonly parent?: string;
  readonly server: string;
  readonly lastActivity: string;
  readonly cost: string;
  readonly watch?: string;
  readonly picker?: ReactNode;
  readonly onOwner?: () => void;
  readonly onCost: () => void;
  readonly onWatch?: () => void;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <Group>
        {owner === undefined ? null : (
          <Row
            title="Owner"
            value={owner}
            trail={onOwner ? "forward" : undefined}
            onPress={onOwner}
          />
        )}
        <Row title="Model" value={model} />
        {number === undefined ? null : <Row title="Mission" value={`M-${number}`} />}
        {parent === undefined ? null : <Row title="Started from" value={parent} />}
        <Row title="Server" value={server} />
        <Row title="Last activity" value={lastActivity} />
        <Row title="Cost" value={cost} trail="forward" onPress={onCost} />
      </Group>
      {children}
      {watch === undefined ? null : (
        <>
          <SectionHeader title="Pull requests" />
          <Group>
            <Row
              title="Watch"
              detail="Wakes the agent when checks fail, a review lands or it conflicts"
              value={watch}
              trail={onWatch ? "choose" : undefined}
              onPress={onWatch}
            />
          </Group>
        </>
      )}
      <Txt> </Txt>
      {picker}
    </Sheet>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    pressed: { opacity: 0.6 },
    view: { height: 44, justifyContent: "center" },
    viewPill: {
      height: 32,
      paddingLeft: 12,
      paddingRight: 9,
      borderRadius: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: colors.active,
    },
    find: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingRight: 4 },
    banner: { paddingHorizontal: 16, paddingTop: 10 },
  }),
);
