import type { Mission } from "@chef/domain";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export function useArchiveMission() {
  const router = useRouter();
  const navigate = useNavigate();

  return async function archiveMission(mission: Mission): Promise<boolean> {
    try {
      await desktop.request({
        type: "set-mission-archived",
        missionId: mission.id,
        archived: true,
      });
    } catch (failure) {
      toast.error(userMessage(failure));

      return false;
    }

    toast.success("Mission archived", {
      action: {
        label: "Undo",
        onClick: () => {
          desktop
            .request({ type: "set-mission-archived", missionId: mission.id, archived: false })
            .catch((failure: Error) => toast.error(userMessage(failure)));
        },
      },
    });

    if (router.matchRoute({ to: "/missions/$missionId", params: { missionId: mission.id } }))
      await navigate({ to: "/" });

    return true;
  };
}
