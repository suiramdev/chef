import { randomAvatar } from "@chef/avatars";
import { allSkills } from "@chef/domain";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { type AgentDraft, useTakenAvatars } from "./editor";

export function useInitialDraft(): AgentDraft {
  const taken = useTakenAvatars();
  const { view } = useDesktopState();
  const [initial] = useState<AgentDraft>(() => ({
    name: "",
    title: "",
    description: "",
    instructions: "",
    avatar: randomAvatar(taken),
    model: null,
    effort: null,
    approvalMode: "auto",
    availability: { type: "everywhere" },
    skills: allSkills,
    mcpServers:
      view.status === "ready" ? view.snapshot.mcpServers.map((server) => server.name) : [],
  }));

  return initial;
}
