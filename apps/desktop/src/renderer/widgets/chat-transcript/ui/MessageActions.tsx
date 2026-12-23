import { IconArrowShareLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareLeft";
import { IconArrowUndoUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUndoUp";
import { IconCheckmark1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconForkCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconForkCode";
import { IconSquareBehindSquare1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSquareBehindSquare1";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

import { formatFullDate } from "../../../shared/lib/relative-time";

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

const dayAndTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function sentTime(createdAt: string): string | null {
  const sent = new Date(createdAt);

  if (!Number.isFinite(sent.getTime())) return null;

  return (sent.toDateString() === new Date().toDateString() ? clockTime : dayAndTime).format(sent);
}

function Action({
  label,
  tooltip = label,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  tooltip?: string;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    />
  );

  // SAFETY: a disabled button gets no pointer or focus events, so a focusable wrapper keeps its reason reachable.
  const trigger: ReactElement = disabled ? (
    <span
      role="button"
      tabIndex={0}
      aria-disabled="true"
      aria-label={`${label}. ${tooltip}`}
      className="inline-flex rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
    />
  ) : (
    button
  );

  return (
    <Tooltip>
      <TooltipTrigger render={trigger}>
        {disabled ? (
          <Button type="button" variant="ghost" size="icon-xs" aria-hidden="true" disabled>
            {children}
          </Button>
        ) : (
          children
        )}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function MenuAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem disabled={disabled} onClick={onClick}>
      {children}
      {label}
    </DropdownMenuItem>
  );
}

export type MessageRewind = {
  disabledReason: string | null;
  role: "user" | "assistant";
  onRewind(): Promise<boolean>;
};

export type MessageFork = {
  disabledReason: string | null;
  onFork(): Promise<void>;
};

export function MessageActions({
  text,
  createdAt,
  align,
  rewind,
  fork,
  onReply,
}: {
  text: string;
  createdAt: string;
  align: "start" | "end";
  rewind?: MessageRewind;
  fork?: MessageFork;
  onReply?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [rewinding, setRewinding] = useState(false);
  const [forking, setForking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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

  async function startFork() {
    setForking(true);

    try {
      await fork?.onFork();
    } finally {
      setForking(false);
    }
  }

  async function confirmRewind() {
    setRewinding(true);

    try {
      if (await rewind?.onRewind()) setConfirming(false);
    } finally {
      setRewinding(false);
    }
  }

  return (
    <div
      role="toolbar"
      data-slot="message-actions"
      data-find-ignore
      aria-label="Message actions"
      className={`-mt-1 flex items-center gap-0.5 ${menuOpen ? "opacity-100" : "opacity-0"} transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100 motion-reduce:transition-none ${align === "end" ? "flex-row-reverse self-end" : "self-start"}`}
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
      {(rewind || fork) && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <Tooltip>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={forking ? "More actions, forking" : "More actions"}
                      disabled={forking}
                    />
                  }
                />
              }
            >
              {forking ? <Spinner /> : <IconDotGrid1x3Horizontal aria-hidden="true" />}
            </TooltipTrigger>
            <TooltipContent>{forking ? "Creating the fork…" : "More actions"}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align={align} className="w-52">
            {rewind && (
              <MenuAction
                label="Rewind to here"
                disabled={rewind.disabledReason !== null}
                onClick={() => setConfirming(true)}
              >
                <IconArrowUndoUp aria-hidden="true" />
              </MenuAction>
            )}
            {fork && (
              <MenuAction
                label="Fork to new mission"
                disabled={fork.disabledReason !== null}
                onClick={() => void startFork()}
              >
                <IconForkCode aria-hidden="true" />
              </MenuAction>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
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
      <AlertDialog open={confirming} onOpenChange={(next) => !rewinding && setConfirming(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconArrowUndoUp />
            </AlertDialogMedia>
            <AlertDialogTitle>Rewind the conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              {rewind?.role === "user"
                ? "Removes this prompt and everything after it. The prompt returns to the composer."
                : "Removes everything after this response."}{" "}
              File changes stay. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rewinding}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={rewinding}
              onClick={() => void confirmRewind()}
            >
              {rewinding && <Spinner />}Rewind
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
