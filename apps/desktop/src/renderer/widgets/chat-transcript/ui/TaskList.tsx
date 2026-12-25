import type { ThreadTasks } from "@chef/client-runtime/thread-projection";
import type { AgentTaskStatus } from "@chef/domain";
import { Spinner } from "@chef/ui/components/spinner";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconDone } from "@pixilui/icons/react/done";
import { IconProgress } from "@pixilui/icons/react/progress";
import { useId, useState, type ReactNode } from "react";

const statuses: Record<AgentTaskStatus, { label: string; tone: string; icon: ReactNode }> = {
  done: {
    label: "Done",
    tone: "text-diff-added-foreground",
    icon: <IconDone aria-hidden="true" className="size-3.5" />,
  },
  "in-progress": {
    label: "In progress",
    tone: "",
    icon: <Spinner aria-hidden="true" role={undefined} className="size-3.5" />,
  },
  pending: {
    label: "Pending",
    tone: "text-muted-foreground",
    icon: <IconProgress aria-hidden="true" className="size-3.5" />,
  },
};

const titleTone: Record<AgentTaskStatus, string> = {
  done: "",
  "in-progress": "font-medium",
  pending: "text-muted-foreground",
};

function TaskIcon({ status }: { status: AgentTaskStatus }) {
  const [initial] = useState(status);
  const { tone, icon } = statuses[status];

  return (
    <span
      data-pxi-play={status !== initial || undefined}
      className={`inline-flex shrink-0 ${tone}`}
    >
      {icon}
    </span>
  );
}

export function TaskList({ entry }: { entry: ThreadTasks }) {
  const heading = useId();
  const done = entry.tasks.filter((task) => task.status === "done").length;

  return (
    <section aria-labelledby={heading} data-slot="task-list" className="min-w-0 text-sm">
      <p id={heading} className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground">
        <IconChecklist aria-hidden="true" className="size-3 shrink-0" />
        Tasks · {done} of {entry.tasks.length}
      </p>
      <ol>
        {entry.tasks.map((task, index) => {
          const { label } = statuses[task.status];

          return (
            <li key={`${index}:${task.title}`} className="flex min-h-6 min-w-0 items-center gap-2">
              <TaskIcon status={task.status} />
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
