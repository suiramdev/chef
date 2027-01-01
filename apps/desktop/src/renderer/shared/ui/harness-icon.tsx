import type { AgentHarnessId } from "@chef/domain";

import chefLogo from "../../../../assets/chef.svg";

const icons: Readonly<Record<AgentHarnessId, string>> = { chef: chefLogo };

export function HarnessIcon({ harnessId }: { harnessId: AgentHarnessId }) {
  return (
    <img src={icons[harnessId]} alt="" aria-hidden="true" className="size-4 shrink-0 dark:invert" />
  );
}
