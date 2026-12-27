import { Option, Schema } from "effect";
import { useState } from "react";

const DismissedWorkDone = Schema.fromJsonString(
  Schema.Struct({ messageId: Schema.String, steps: Schema.Array(Schema.String) }),
);

const storageKey = (missionId: string) => `chef.dismissed-work-done:${missionId}`;

function readDismissed(missionId: string, messageId: string | null): ReadonlySet<string> {
  return Schema.decodeUnknownOption(DismissedWorkDone)(
    localStorage.getItem(storageKey(missionId)),
  ).pipe(
    Option.filter((dismissed) => dismissed.messageId === messageId),
    Option.match({
      onNone: () => new Set<string>(),
      onSome: (dismissed) => new Set(dismissed.steps),
    }),
  );
}

export function useDismissedWorkDone(missionId: string, messageId: string | null) {
  const [dismissed, setDismissed] = useState(() => ({
    missionId,
    messageId,
    steps: readDismissed(missionId, messageId),
  }));

  if (dismissed.missionId !== missionId || dismissed.messageId !== messageId)
    setDismissed({ missionId, messageId, steps: readDismissed(missionId, messageId) });

  function dismiss(step: string) {
    const steps = new Set(dismissed.steps).add(step);

    localStorage.setItem(storageKey(missionId), JSON.stringify({ messageId, steps: [...steps] }));
    setDismissed({ missionId, messageId, steps });
  }

  return { dismissed: dismissed.steps, dismiss };
}
