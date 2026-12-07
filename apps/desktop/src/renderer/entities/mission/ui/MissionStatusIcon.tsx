import { Spinner } from "@chef/ui/components/spinner";

// SAFETY: a Mission is "In progress" while any of its threads has a Run; otherwise it is "Completed". These two words are the only Mission states the interface shows.
export type MissionStatus = "In progress" | "Completed";

export const missionStatus = (active: boolean): MissionStatus =>
  active ? "In progress" : "Completed";

export function MissionStatusIcon({ status }: { status: MissionStatus }) {
  return status === "In progress" ? (
    <span aria-hidden="true" className="flex shrink-0 text-primary">
      <Spinner role={undefined} className="size-3.5" />
    </span>
  ) : null;
}
