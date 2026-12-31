import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import type { Snapshot } from "@chef/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSetupStore } from "../features/setup";
import { forgetWorkspaceRefreshes } from "../pages/mission";
import { isFirstLaunch, Onboarding, SetupBar } from "../pages/onboarding";
import {
  desktop,
  DesktopStateContext,
  type DesktopView,
  localServerId,
  type ServerInfo,
  type ServerView,
} from "../shared/api";
import {
  environmentStore,
  usePendingMissionDeletionsStore,
  withoutPendingDeletions,
} from "../shared/model";
import { AddAgentDialog, CopyAgentDialog } from "../widgets/agent-form";
import { CapsLight } from "./CapsLight";
import { CommandPalette } from "./CommandPalette";
import { LayoutView } from "./LayoutView";
import { Navigation } from "./Navigation";
import { Notifications } from "./Notifications";
import { usePageTabsStore } from "./page-tabs";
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

    if (window.chef.onboarding) useSetupStore.getState().meet(isFirstLaunch(snapshot));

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

  const activeTab = usePageTabsStore((state) => state.activeId);
  const setup = useSetupStore(({ phase, step }) =>
    !window.chef.onboarding || phase !== "running"
      ? "off"
      : step === "mission"
        ? "mission"
        : "steps",
  );

  usePageTabsSync(visibleView, visibleServers);

  return (
    <DesktopStateContext.Provider
      value={{
        view: visibleView,
        local: { view: visibleView, connectionLost },
        refresh,
        connectionLost,
        servers: visibleServers,
        server: null,
      }}
    >
      <UpdateSounds />
      <Notifications />
      <CapsLight />
      <ReleaseToasts />
      {visibleView.status === "ready" && setup === "steps" ? (
        <Onboarding />
      ) : (
        <LayoutView
          status={visibleView.status}
          connectionLost={connectionLost}
          navigation={
            <>
              <Navigation view={visibleView} />
              <AddAgentDialog />
              <CopyAgentDialog />
              <CommandPalette />
            </>
          }
          tabs={<PageTabBar view={visibleView} servers={visibleServers} />}
          footer={setup === "mission" && <SetupBar tab={activeTab} />}
          onReconnect={() => void refresh()}
        >
          <PageTabPanels />
        </LayoutView>
      )}
    </DesktopStateContext.Provider>
  );
}
