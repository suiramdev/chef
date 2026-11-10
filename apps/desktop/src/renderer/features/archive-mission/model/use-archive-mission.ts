import type { Mission } from "@chef/domain";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export function useArchiveMission(mission: Mission, onArchived?: () => void) {
  const router = useRouter();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  async function archive() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);

    try {
      await desktop.request({
        type: "set-mission-archived",
        missionId: mission.id,
        archived: true,
      });
    } catch (failure) {
      toast.error(userMessage(failure));

      return;
    } finally {
      inFlight.current = false;
      setPending(false);
    }

    onArchived?.();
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
  }

  return { archive, pending };
}
