import type { SnapshotCommand } from "@chef/protocol";
import { useState } from "react";

import { useSend } from "../model/remote";
import { Switch } from "../ui/controls";
import { Row } from "../ui/list";

export function useSave(key: string) {
  const { busy, pending, send } = useSend(key);

  return {
    busy,
    pending,
    save: (command: SnapshotCommand) =>
      send(command, "snapshot", { timeoutMs: 30_000 }).then((reply) => reply !== null),
  };
}

export function SwitchRow({
  title,
  detail,
  value,
  disabled,
  onChange,
}: {
  readonly title: string;
  readonly detail?: string;
  readonly value: boolean;
  readonly disabled?: boolean;
  readonly onChange: (value: boolean) => Promise<boolean | object | null> | void;
}) {
  const [asked, setAsked] = useState<boolean | null>(null);

  return (
    <Row
      title={title}
      detail={detail}
      control={
        <Switch
          label={title}
          value={asked ?? value}
          disabled={disabled}
          onChange={(next) => {
            setAsked(next);
            void Promise.resolve(onChange(next)).finally(() => setAsked(null));
          }}
        />
      }
    />
  );
}
