import type { ConnectionLoss } from "@chef/client-runtime/thread-projection";
import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { ConnectionLostToastView } from "./ConnectionLostToastView";

export function ConnectionLostToast({
  loss,
  disabled,
  onContinue,
}: {
  loss: ConnectionLoss;
  disabled: boolean;
  onContinue: () => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  async function resume() {
    setSending(true);
    setError(undefined);

    try {
      await onContinue();
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <ConnectionLostToastView
      resuming={loss.resuming}
      message={loss.message}
      error={error}
      disabled={disabled}
      sending={sending}
      onContinue={() => void resume()}
    />
  );
}
