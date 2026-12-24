import { ComposerToast } from "@chef/ui/components/composer";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { ReactNode } from "react";

import type { PlanLimit } from "../../../entities/agent-model";

export function PlanLimitToast({ limit, action }: { limit: PlanLimit; action: ReactNode }) {
  return <ComposerToast icon={<IconWarning />} title={limit.text} action={action} />;
}
