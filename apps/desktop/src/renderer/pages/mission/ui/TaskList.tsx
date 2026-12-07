import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import type { AgentTaskStatus } from "@chef/domain";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, type ReactNode } from "react";

import type { ThreadTasks } from "../model/thread-projection";

const statuses: Record<AgentTaskStatus, { label: string; tone: string; icon: ReactNode }> = {
  done: {
    label: "Done",
    tone: "text-diff-added-foreground",
    icon: <IconCircleCheck aria-hidden="true" className="size-3.5" />,
  },
  "in-progress": {
    label: "In progress",
    tone: "text-primary",
    icon: <Spinner aria-hidden="true" role={undefined} className="size-3.5" />,
  },
  pending: {
    label: "Pending",
    tone: "text-muted-foreground",
    icon: <IconCircleDotted aria-hidden="true" className="size-3.5" />,
  },
};

const titleTone: Record<AgentTaskStatus, string> = {
  done: "",
  "in-progress": "font-medium",
  pending: "text-muted-foreground",
};

export function TaskList({ entry }: { entry: ThreadTasks }) {
  const heading = useId();
  const done = entry.tasks.filter((task) => task.status === "done").length;

  return (
    <section aria-labelledby={heading} data-slot="task-list" className="min-w-0 ps-8 text-sm">
      <p id={heading} className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground">
        <IconChecklist aria-hidden="true" className="size-3 shrink-0" />
        Tasks · {done} of {entry.tasks.length}
      </p>
      <ol>
        {entry.tasks.map((task, index) => {
          const { label, tone, icon } = statuses[task.status];

          return (
            <li key={`${index}:${task.title}`} className="flex min-h-6 min-w-0 items-center gap-2">
              <span className={`inline-flex shrink-0 ${tone}`}>{icon}</span>
              <span className="sr-only">{label}: </span>
              <span className={`min-w-0 wrap-anywhere ${titleTone[task.status]}`}>
                {task.title}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
