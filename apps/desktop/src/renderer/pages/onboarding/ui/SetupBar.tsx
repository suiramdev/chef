import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { SetupSteps, useSetupStore } from "../../../features/setup";
import { useDesktopState } from "../../../shared/api";
import { useSetupNavigation } from "../model/navigation";
import { SetupBarView } from "./SetupBarView";

const visited = { current: false };

export function SetupBar({ tab }: { tab: string | null }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const { back } = useSetupNavigation("mission");
  const leave = useSetupStore((state) => state.leave);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const started = (snapshot?.missions.length ?? 0) > 0;
  const project = useRef(snapshot?.projects.find(({ archivedAt }) => archivedAt === null)?.id);

  const replacesTab = useRef(visited.current ? undefined : (tab ?? undefined));

  useEffect(() => {
    visited.current = true;
    void navigate({
      to: "/",
      search: project.current ? { projectId: project.current } : {},
      state: { replacesTab: replacesTab.current },
    });
  }, [navigate]);

  useEffect(() => {
    if (started) leave();
  }, [started, leave]);

  return <SetupBarView steps={<SetupSteps />} onBack={back} onSkip={leave} />;
}
