import { IconArrowShareLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareLeft";
import { IconCheckmark1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1";
import { IconSquareBehindSquare1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSquareBehindSquare1";
import { Button } from "@chef/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatFullDate } from "../../../shared/lib/relative-time";

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

const dayAndTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function sentTime(createdAt: string): string | null {
  const sent = new Date(createdAt);

  if (!Number.isFinite(sent.getTime())) return null;

  return (sent.toDateString() === new Date().toDateString() ? clockTime : dayAndTime).format(sent);
}

function Action({
  label,
  tooltip = label,
  onClick,
  children,
}: {
  label: string;
  tooltip?: string;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export function MessageActions({
  text,
  createdAt,
  align,
  onReply,
}: {
  text: string;
  createdAt: string;
  align: "start" | "end";
  onReply?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const time = sentTime(createdAt);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  async function copy() {
    await navigator.clipboard?.writeText(text);
    setCopied(true);

    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div
      role="toolbar"
      aria-label="Message actions"
      className={`flex items-center gap-0.5 opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100 motion-reduce:transition-none ${align === "end" ? "flex-row-reverse self-end" : "self-start"}`}
    >
      <Action label={copied ? "Copied" : "Copy message"} onClick={() => void copy()}>
        {copied ? (
          <IconCheckmark1 aria-hidden="true" />
        ) : (
          <IconSquareBehindSquare1 aria-hidden="true" />
        )}
      </Action>
      {onReply && (
        <Action label="Reply" tooltip="Reply to this message" onClick={onReply}>
          <IconArrowShareLeft aria-hidden="true" />
        </Action>
      )}
      {time && (
        <Tooltip>
          <TooltipTrigger
            render={
              <time
                dateTime={createdAt}
                className="px-1.5 text-xs text-muted-foreground tabular-nums"
              />
            }
          >
            {time}
          </TooltipTrigger>
          <TooltipContent>{formatFullDate(createdAt)}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
