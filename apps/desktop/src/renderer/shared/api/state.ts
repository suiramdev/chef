import type { Snapshot } from "@chef/protocol";
import { createContext, useContext } from "react";

export type DesktopView =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; snapshot: Snapshot };

export const DesktopStateContext = createContext<{
  view: DesktopView;
  connectionLost: boolean;
  refresh(): Promise<void>;
} | null>(null);

export function useDesktopState() {
  const state = useContext(DesktopStateContext);

  if (!state) throw new Error("Desktop state is unavailable outside the application layout");
  return state;
}
