import type { ThreadTasks } from "@chef/client-runtime/thread-projection";

import { TaskListView, TaskRowView } from "./TaskListView";

export function TaskList({ entry }: { entry: ThreadTasks }) {
  return (
    <TaskListView
      done={entry.tasks.filter((task) => task.status === "done").length}
      total={entry.tasks.length}
    >
      {entry.tasks.map((task, index) => (
        <TaskRowView key={`${index}:${task.title}`} title={task.title} status={task.status} />
      ))}
    </TaskListView>
  );
}
