import { ComposerToast } from "@chef/ui/components/composer";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { ReactNode } from "react";

export function PlanLimitToast({ text, action }: { text: string; action: ReactNode }) {
  return <ComposerToast icon={<IconWarning />} title={text} action={action} />;
}
