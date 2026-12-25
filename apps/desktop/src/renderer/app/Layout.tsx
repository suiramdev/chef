import type { Snapshot } from "@chef/protocol";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@chef/ui/components/sidebar";
import { LoadingText } from "@chef/ui/components/spinner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { forgetWorkspaceRefreshes } from "../pages/mission";
import {
  desktop,
  DesktopStateContext,
  type DesktopView,
  localServerId,
  type ServerInfo,
  type ServerView,
} from "../shared/api";
import { reuseEqual } from "../shared/lib/reuse-equal";
import {
  environmentStore,
  usePendingMissionDeletionsStore,
  withoutPendingDeletions,
} from "../shared/model";
import { AddAgentDialog } from "../widgets/agent-form";
import { CommandPalette } from "./CommandPalette";
import { Navigation } from "./Navigation";
import { Notifications } from "./Notifications";
import { PageTabBar, PageTabPanels, usePageTabsSync } from "./PageTabs";
import { ReleaseToasts } from "./ReleaseToasts";
import { UpdateSounds } from "./UpdateSounds";

function useRemoteServers(): ReadonlyArray<ServerView> {
  const [servers, setServers] = useState<ReadonlyArray<ServerView>>([]);

  useEffect(() => {
    let active = true;
    let statuses = new Map<string, ServerInfo["status"]>();
    const revisions = new Map<string, number>();

    const receive = (serverId: string, snapshot: Snapshot) => {
      if (!active || snapshot.revision <= (revisions.get(serverId) ?? 0)) return;
      revisions.set(serverId, snapshot.revision);
      usePendingMissionDeletionsStore
        .getState()
        .reconcileServer(serverId, new Set(snapshot.missions.map((mission) => mission.id)));

      environmentStore(serverId)
        .getState()
        .syncAccounts(snapshot.agentAccounts.map((account) => account.id));

      setServers((current) =>
        current.map((server) =>
          server.info.id === serverId
            ? {
                ...server,
                snapshot: server.snapshot ? reuseEqual(server.snapshot, snapshot) : snapshot,
              }
            : server,
        ),
      );
    };

    const apply = (list: ReadonlyArray<ServerInfo>) => {
      if (!active) return;
      const remote = list.filter((server) => server.id !== localServerId);

      for (const info of remote) {
        if (info.status !== "connected" || statuses.get(info.id) === "connected") continue;
        revisions.delete(info.id);
        environmentStore(info.id).getState().revalidate();
        void desktop.serverSnapshot(info.id).then(
          (snapshot) => receive(info.id, snapshot),
          () => undefined,
        );
      }

      statuses = new Map(remote.map((server) => [server.id, server.status]));
      setServers((current) =>
        remote.map((info) => ({
          info,
          snapshot:
            info.status === "off"
              ? null
              : (current.find((server) => server.info.id === info.id)?.snapshot ?? null),
        })),
      );
    };

    const unsubscribeServers = desktop.onServersChange(apply);
    const unsubscribeSnapshots = desktop.onServerSnapshot(receive);

    void desktop.servers().then(apply, () => undefined);

    return () => {
      active = false;
      unsubscribeServers();
      unsubscribeSnapshots();
    };
  }, []);

  return servers;
}

export function Layout() {
  const servers = useRemoteServers();
  const [view, setView] = useState<DesktopView>({ status: "loading" });
  const pendingDeletions = usePendingMissionDeletionsStore((state) => state.pending);
  const [connectionLost, setConnectionLost] = useState(false);
  const hadConnected = useRef(false);
  const disconnected = useRef(false);
  const generation = useRef(0);
  const shownRevision = useRef(0);
  // SAFETY: a snapshot no newer than the one shown is a duplicate or arrived out of order; applying it would redo the whole render or roll the view back. Unchanged entities keep their identity so only what changed re-renders.
  const show = useCallback((snapshot: Snapshot) => {
    hadConnected.current = true;
    setConnectionLost(false);

    if (snapshot.revision <= shownRevision.current) return;
    shownRevision.current = snapshot.revision;
    usePendingMissionDeletionsStore
      .getState()
      .reconcileServer(localServerId, new Set(snapshot.missions.map((mission) => mission.id)));

    environmentStore()
      .getState()
      .syncAccounts(snapshot.agentAccounts.map((account) => account.id));

    setView((current) => ({
      status: "ready",
      snapshot: current.status === "ready" ? reuseEqual(current.snapshot, snapshot) : snapshot,
    }));
  }, []);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setView((current) => (current.status === "ready" ? current : { status: "loading" }));

    try {
      const snapshot = await desktop.request({ type: "snapshot" });

      if (request === generation.current) show(snapshot);
    } catch {
      if (request === generation.current) {
        setConnectionLost(true);
        setView((current) => (current.status === "ready" ? current : { status: "error" }));
      }
    }
  }, [show]);

  useEffect(() => {
    const unsubscribeSnapshot = desktop.onSnapshotChange((snapshot) => {
      generation.current++;
      show(snapshot);
    });

    const unsubscribeConnection = desktop.onConnectionChange(({ connected }) => {
      if (!connected) {
        if (hadConnected.current && !disconnected.current) {
          disconnected.current = true;
        }

        generation.current++;
        shownRevision.current = 0;
        setConnectionLost(true);
        setView((current) => (current.status === "ready" ? current : { status: "error" }));
      } else if (disconnected.current) {
        disconnected.current = false;
        forgetWorkspaceRefreshes();
        void refresh();
        environmentStore().getState().revalidate();
      }
    });

    const unsubscribeLogin = desktop.onAgentAccountLogin((login) =>
      environmentStore().getState().receiveLogin(login),
    );

    void refresh();

    return () => {
      generation.current++;
      unsubscribeSnapshot();
      unsubscribeConnection();
      unsubscribeLogin();
    };
  }, [refresh, show]);

  const visibleView = useMemo<DesktopView>(
    () =>
      view.status === "ready"
        ? {
            status: "ready",
            snapshot: withoutPendingDeletions(view.snapshot, pendingDeletions),
          }
        : view,
    [view, pendingDeletions],
  );

  const visibleServers = useMemo<ReadonlyArray<ServerView>>(() => {
    if (pendingDeletions.size === 0) return servers;
    let changed = false;
    const next = servers.map((server) => {
      if (!server.snapshot) return server;
      const snapshot = withoutPendingDeletions(server.snapshot, pendingDeletions);

      if (snapshot === server.snapshot) return server;
      changed = true;

      return { ...server, snapshot };
    });

    return changed ? next : servers;
  }, [servers, pendingDeletions]);

  usePageTabsSync(visibleView, visibleServers);

  return (
    <DesktopStateContext.Provider
      value={{
        view: visibleView,
        refresh,
        connectionLost,
        servers: visibleServers,
        server: null,
      }}
    >
      <UpdateSounds />
      <Notifications />
      <ReleaseToasts />
      <SidebarProvider className="h-svh">
        <button
          type="button"
          onClick={() => document.getElementById("main-content")?.focus()}
          className="sr-only fixed z-50 rounded-md bg-background p-3 focus:not-sr-only"
        >
          Skip to content
        </button>
        <Navigation view={visibleView} />
        <AddAgentDialog />
        <CommandPalette />
        <SidebarInset className="min-h-0 min-w-0">
          <header
            data-title-bar
            className="flex h-10 min-w-0 shrink-0 items-center gap-2 px-2 mac:max-md:pl-20 mac:md:[.peer[data-collapsible=icon]~*_&]:pl-8"
          >
            <SidebarTrigger aria-label="Toggle sidebar" />
            {visibleView.status === "ready" && (
              <PageTabBar view={visibleView} servers={visibleServers} />
            )}
          </header>
          <div
            id="main-content"
            tabIndex={-1}
            aria-busy={visibleView.status === "loading"}
            className="relative mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-muted/50 outline-none md:ml-0"
          >
            {visibleView.status === "ready" && connectionLost && (
              <section aria-label="Service connection">
                <Alert role="status">
                  <AlertTitle>Connection lost</AlertTitle>
                  <AlertDescription>
                    <p>
                      Reconnect to refresh your workspace and terminal status. The agent may still
                      be running.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void refresh()}
                    >
                      Reconnect
                    </Button>
                  </AlertDescription>
                </Alert>
              </section>
            )}
            {visibleView.status === "loading" ? (
              <div role="status" className="flex flex-1 items-center justify-center p-8">
                <LoadingText>Connecting to your local workspace…</LoadingText>
              </div>
            ) : visibleView.status === "error" ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>
                    <h1>Connection lost</h1>
                  </EmptyTitle>
                  <EmptyDescription>
                    The local service isn’t available. Your data stays on this computer.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button type="button" onClick={() => void refresh()}>
                    Reconnect
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <PageTabPanels />
            )}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </DesktopStateContext.Provider>
  );
}
