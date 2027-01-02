import { useDesktopState } from "../../../shared/api";
import { useSetupProviders } from "./providers";
import { type SetupStep, useSetupStore } from "./store";

export function useSetupProgress(): Readonly<Record<SetupStep, boolean>> {
  const { view } = useDesktopState();
  const { connected } = useSetupProviders();
  const passed = useSetupStore((state) => state.passed);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const active = (item: { readonly archivedAt: string | null }) => item.archivedAt === null;

  return {
    provider: connected.length > 0,
    project: snapshot?.projects.some(active) ?? false,
    agent: snapshot?.bots.some(active) ?? false,
    permissions: passed.includes("permissions"),
    mission: (snapshot?.missions.length ?? 0) > 0,
  };
}
