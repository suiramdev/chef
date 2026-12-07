import { Spinner } from "@chef/ui/components/spinner";

// SAFETY: a Mission is "In progress" while any of its threads has a Run; otherwise it is "Completed". These two words are the only Mission states the interface shows.
export type MissionStatus = "In progress" | "Completed";

export const missionStatus = (active: boolean): MissionStatus =>
  active ? "In progress" : "Completed";

// SAFETY: only work in progress gets an icon; a finished Mission shows none, and its status stays in the text and accessible descriptions.
export function MissionStatusIcon({ status }: { status: MissionStatus }) {
  return status === "In progress" ? (
    <span aria-hidden="true" className="flex shrink-0 text-sidebar-primary">
      <Spinner role={undefined} className="size-3.5" />
    </span>
  ) : null;
}
