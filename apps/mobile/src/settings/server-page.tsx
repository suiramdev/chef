import type { Snapshot } from "@chef/protocol";
import type { ReactNode } from "react";
import { useState } from "react";

import type { EnvironmentView } from "../model/environments";
import { setPreferences } from "../model/preferences";
import { allows, useEnvironments, useSettingsServer } from "../model/use-environments";
import { PickSheet } from "../ui/pick-sheet";
import { ServerPageView } from "./server-page-view";

export type ServerPage = {
  readonly environment: EnvironmentView;
  readonly snapshot: Snapshot;
  readonly editable: boolean;
};

export function ServerPageScreen({
  title,
  actions,
  footer,
  onRefresh,
  refreshing,
  scope = "admin",
  children,
}: {
  readonly title: string;
  readonly actions?: (page: ServerPage) => ReactNode;
  readonly footer?: ReactNode;
  readonly onRefresh?: () => void;
  readonly refreshing?: boolean;
  readonly scope?: "admin" | "operate" | "read";
  readonly children: (page: ServerPage) => ReactNode;
}) {
  const all = useEnvironments();
  const environment = useSettingsServer();
  const [choosing, setChoosing] = useState(false);
  const snapshot = environment?.snapshot ?? null;
  const connected = environment?.state === "connected";
  const page =
    environment && snapshot
      ? { environment, snapshot, editable: connected && allows(environment, scope) }
      : null;

  return (
    <ServerPageView
      title={title}
      server={environment?.label}
      state={
        !environment
          ? "unpaired"
          : !page
            ? "unreachable"
            : !connected
              ? "offline"
              : page.editable
                ? "editable"
                : "read-only"
      }
      scope={scope}
      actions={page ? actions?.(page) : undefined}
      footer={footer}
      onChooseServer={all.length > 1 ? () => setChoosing(true) : undefined}
      onRefresh={onRefresh}
      refreshing={refreshing}
      picker={
        <PickSheet
          open={choosing}
          title="Server"
          value={environment?.key}
          options={all.map((entry) => ({ value: entry.key, label: entry.label }))}
          onClose={() => setChoosing(false)}
          onPick={(settingsServer) => {
            setChoosing(false);
            setPreferences({ settingsServer });
          }}
        />
      }
    >
      {page ? children(page) : null}
    </ServerPageView>
  );
}
