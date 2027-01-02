import { Speck } from "@chef/ui/components/speck";

export type MissionStatus = "In progress" | "Completed";

export const missionStatus = (active: boolean): MissionStatus =>
  active ? "In progress" : "Completed";

export function MissionStatusIcon({ status }: { status: MissionStatus }) {
  return status === "In progress" ? <Speck state="busy" /> : null;
}
