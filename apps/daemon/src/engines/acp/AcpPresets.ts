import type { EngineKind } from "../Engine";

export type AcpPresetId = Extract<EngineKind, "omp" | "opencode-acp">;

export interface AcpPreset {
  readonly id: AcpPresetId;
  readonly displayName: string;
  readonly command: string;
  readonly args: readonly string[];
}

export const acpPresets: { readonly [Id in AcpPresetId]: AcpPreset & { readonly id: Id } } = {
  omp: { id: "omp", displayName: "OMP", command: "omp", args: ["acp"] },
  "opencode-acp": {
    id: "opencode-acp",
    displayName: "OpenCode (ACP fallback)",
    command: "opencode",
    args: ["acp"],
  },
};
