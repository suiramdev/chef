import {
  connectTerminal,
  type TerminalConnection,
  type TerminalSource,
} from "@chef/client-runtime/terminal-stream";
import type { Mission, Project, TerminalSession } from "@chef/domain";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";

import { environments, type EnvironmentView } from "../model/environments";
import { messageOf } from "../model/remote";
import { allows } from "../model/use-environments";
import { Chip } from "../ui/controls";
import { domEngine } from "../ui/dom-engine";
import TerminalDom, { type TerminalScreen } from "../ui/terminal.dom";
import { toastError } from "../ui/toast";
import { MissionTerminalView, NoTerminalView, ShellView } from "./terminal-view";

const inputLimit = 8192;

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
    <ShellView
      note={note}
      again={ended ? "New shell" : state === "error" ? "Reconnect" : undefined}
      onAgain={() => setAttempt((count) => count + 1)}
      onKey={(data) => void type(data)}
    >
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
    </ShellView>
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

  const missing =
    environment.hello && !allows(environment, "terminal")
      ? "locked"
      : mission.archivedAt === null
        ? null
        : "archived";

  if (missing)
    return (
      <NoTerminalView
        reason={missing}
        server={environment.label}
        onScan={() => router.push("/pair")}
      />
    );

  return (
    <MissionTerminalView
      choices={
        mission.workspaces.length > 1
          ? mission.workspaces.map(({ repositoryId }) => (
              <Chip
                key={repositoryId}
                label={
                  project?.repositories.find((repository) => repository.id === repositoryId)
                    ?.name ?? "Repository"
                }
                active={repositoryId === active?.repositoryId}
                onPress={() => setChosen(repositoryId)}
              />
            ))
          : null
      }
    >
      <Shell
        key={active?.repositoryId ?? "none"}
        environment={environment}
        mission={mission}
        repositoryId={active?.repositoryId}
      />
    </MissionTerminalView>
  );
}

const styles = StyleSheet.create({ dom: { flex: 1, backgroundColor: "#111111" } });
