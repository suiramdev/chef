import { Spinner } from "@chef/ui/components/spinner";

export type MissionStatus = "In progress" | "Completed";

export const missionStatus = (active: boolean): MissionStatus =>
  active ? "In progress" : "Completed";

export function MissionStatusIcon({ status }: { status: MissionStatus }) {
  return status === "In progress" ? (
    <span aria-hidden="true" className="flex shrink-0 text-muted-foreground">
      <Spinner role={undefined} className="size-3.5" />
    </span>
  ) : null;
}
