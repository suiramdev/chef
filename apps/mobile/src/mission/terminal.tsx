import {
  connectTerminal,
  type TerminalConnection,
  type TerminalSource,
} from "@chef/client-runtime/terminal-stream";
import type { Mission, Project, TerminalSession } from "@chef/domain";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { environments, type EnvironmentView } from "../model/environments";
import { messageOf } from "../model/remote";
import { allows } from "../model/use-environments";
import { AboveKeyboard } from "../ui/above-keyboard";
import { Button, Chip, ChipStrip } from "../ui/controls";
import { domEngine } from "../ui/dom-engine";
import { Empty } from "../ui/feedback";
import { Icon, type IconName } from "../ui/icon";
import TerminalDom, { type TerminalScreen } from "../ui/terminal.dom";
import { Txt } from "../ui/text";
import { toastError } from "../ui/toast";

const night = "#111111";
const inputLimit = 8192;

const keys: ReadonlyArray<{
  readonly label: string;
  readonly text?: string;
  readonly icon?: IconName;
  readonly data: string;
}> = [
  { label: "Escape", text: "esc", data: "\u001b" },
  { label: "Tab", text: "tab", data: "\t" },
  { label: "Control C", text: "^C", data: "\u0003" },
  { label: "Control D", text: "^D", data: "\u0004" },
  { label: "Left", icon: "arrow-left", data: "\u001b[D" },
  { label: "Up", icon: "arrow-up", data: "\u001b[A" },
  { label: "Down", icon: "arrow-down", data: "\u001b[B" },
  { label: "Right", icon: "arrow-right", data: "\u001b[C" },
];

const sourceOf = (key: string): TerminalSource => ({
  attachTerminal: async (command) =>
    (await environments.call(key, command, "terminal-replay", 30_000)).replay,
  onTerminalEvent: (listener) =>
    environments.onPush(key, (push) => {
      if (push.type === "terminal-event") listener(push.event);
    }),
  onConnectionChange: (listener) => {
    let connected = environments.connection(key)?.state === "connected";

    return environments.subscribe(() => {
      const next = environments.connection(key)?.state === "connected";

      if (next === connected) return;
      connected = next;
      listener({ connected });
    });
  },
});

function Shell({
  environment,
  mission,
  repositoryId,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly repositoryId: string | undefined;
}) {
  const insets = useSafeAreaInsets();
  const screen = useRef<TerminalScreen>(null);
  const size = useRef({ cols: 80, rows: 24 });
  const [measured, setMeasured] = useState(false);
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [state, setState] = useState<TerminalConnection>("replaying");
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<TerminalSession | null>(null);
  latest.current = session;
  const { key } = environment;
  const connected = environment.state === "connected";
  const missionId = mission.id;
  const ready = measured && (connected || session !== null);

  useEffect(() => {
    if (!ready) return;
    let stream: ReturnType<typeof connectTerminal> | null = null;
    let gone = false;

    const open = async () => {
      try {
        const known = environments
          .getSnapshot()
          .find((entry) => entry.key === key)
          ?.snapshot?.sessions.find(
            (entry) =>
              entry.kind === "terminal" &&
              entry.missionId === missionId &&
              entry.status === "running" &&
              (repositoryId === undefined || entry.repositoryId === repositoryId),
          );

        const opened =
          known?.kind === "terminal"
            ? known
            : (
                await environments.call(
                  key,
                  { type: "open-terminal", missionId, repositoryId, ...size.current },
                  "terminal-opened",
                  30_000,
                )
              ).session;

        if (gone) return;
        screen.current?.reset();
        setSession(opened);
        stream = connectTerminal(sourceOf(key), opened, {
          write: (data) => {
            screen.current?.write(data);

            return Promise.resolve();
          },
          session: setSession,
          state: setState,
          error: (cause) => toastError(messageOf(cause)),
        });
      } catch (cause) {
        if (gone) return;
        setState("error");
        toastError(messageOf(cause));
      }
    };

    void open();

    return () => {
      gone = true;
      stream?.dispose();
    };
  }, [attempt, key, missionId, ready, repositoryId]);

  const type = useCallback(
    (data: string) => {
      const current = latest.current;

      if (!current) return Promise.resolve();

      if (current.status !== "running") {
        if (data.includes("\r")) setAttempt((count) => count + 1);

        return Promise.resolve();
      }

      const send = async () => {
        for (let at = 0; at < data.length; at += inputLimit)
          await environments.call(
            key,
            {
              type: "terminal-input",
              sessionId: current.id,
              data: data.slice(at, at + inputLimit),
            },
            "terminal-ack",
          );
      };

      return send().catch((cause: unknown) => toastError(messageOf(cause)));
    },
    [key],
  );

  const resize = useCallback(
    (next: { cols: number; rows: number }) => {
      size.current = next;
      setMeasured(true);
      const current = latest.current;

      if (!current || current.status !== "running") return Promise.resolve();

      return environments
        .call(key, { type: "terminal-resize", sessionId: current.id, ...next }, "terminal-ack")
        .then(
          () => undefined,
          () => undefined,
        );
    },
    [key],
  );

  const ended = session !== null && session.status !== "running";
  const note = !connected
    ? "Reconnecting…"
    : state === "error"
      ? "The terminal stopped answering."
      : ended
        ? "The shell ended. Press Enter to start another."
        : session === null
          ? "Opening a shell…"
          : null;

  return (
    <AboveKeyboard style={styles.shell}>
      <View style={styles.screen}>
        <TerminalDom
          ref={screen}
          onInput={type}
          onSize={resize}
          dom={{
            ...domEngine,
            style: styles.dom,
            scrollEnabled: false,
            hideKeyboardAccessoryView: true,
            keyboardDisplayRequiresUserAction: false,
          }}
        />
      </View>
      {note ? (
        <View style={styles.note}>
          <Txt variant="caption" style={styles.ink} accessibilityLiveRegion="polite">
            {note}
          </Txt>
          {state === "error" || ended ? (
            <Button
              label={ended ? "New shell" : "Reconnect"}
              size="sm"
              tone="secondary"
              onPress={() => setAttempt((count) => count + 1)}
              style={styles.again}
            />
          ) : null}
        </View>
      ) : null}
      <View style={[styles.keys, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {keys.map(({ label, text, icon, data }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => void type(data)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
          >
            {icon ? (
              <Icon icon={icon} size={18} color="#ffffff" />
            ) : (
              <Txt variant="small" style={styles.ink}>
                {text}
              </Txt>
            )}
          </Pressable>
        ))}
      </View>
    </AboveKeyboard>
  );
}

export function MissionTerminalTab({
  environment,
  mission,
  project,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const active =
    mission.workspaces.find((workspace) => workspace.repositoryId === chosen) ??
    mission.workspaces[0];

  if (environment.hello && !allows(environment, "terminal"))
    return (
      <Empty
        icon="lock"
        title="This phone can’t open a terminal"
        detail={`It was paired without Terminal access. Make a new code on ${environment.label} with Terminal turned on, then scan it.`}
        action={
          <Button label="Scan new code" icon="qr-code" onPress={() => router.push("/pair")} />
        }
      />
    );

  if (mission.archivedAt !== null)
    return (
      <Empty
        icon="terminal"
        title="No terminal here"
        detail="Restore this mission to open its terminal."
      />
    );

  return (
    <View style={styles.shell}>
      {mission.workspaces.length > 1 ? (
        <ChipStrip>
          {mission.workspaces.map(({ repositoryId }) => (
            <Chip
              key={repositoryId}
              label={
                project?.repositories.find((repository) => repository.id === repositoryId)?.name ??
                "Repository"
              }
              active={repositoryId === active?.repositoryId}
              onPress={() => setChosen(repositoryId)}
            />
          ))}
        </ChipStrip>
      ) : null}
      <Shell
        key={active?.repositoryId ?? "none"}
        environment={environment}
        mission={mission}
        repositoryId={active?.repositoryId}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: night },
  screen: { flex: 1, backgroundColor: night },
  dom: { flex: 1, backgroundColor: night },
  ink: { color: "#ffffff" },
  note: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  again: { backgroundColor: "#ffffff" },
  keys: {
    flexDirection: "row",
    gap: 6,
    paddingTop: 8,
    paddingHorizontal: 8,
    backgroundColor: "#1d1d1d",
  },
  key: {
    flex: 1,
    height: 42,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  keyPressed: { backgroundColor: "rgba(255, 255, 255, 0.3)" },
});
