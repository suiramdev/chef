import type { Bot } from "@chef/domain";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { DeleteAgentDialogView } from "./DeleteAgentDialogView";

export function DeleteAgentDialog({
  agent,
  open,
  onOpenChange,
  onDeleted,
}: {
  agent: Bot;
  open: boolean;
  onOpenChange(open: boolean): void;
  onDeleted?(): void;
}) {
  function remove() {
    onOpenChange(false);

    desktop.changeBot({ type: "delete-bot", botId: agent.id }).then(
      () => {
        toast.success(`${agent.name} deleted`);
        onDeleted?.();
      },
      (failure) => toast.error(userMessage(failure)),
    );
  }

  return (
    <DeleteAgentDialogView
      name={agent.name}
      open={open}
      onOpenChange={onOpenChange}
      onDelete={remove}
    />
  );
}
