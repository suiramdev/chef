import { IconArrowCornerDownRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowCornerDownRight";
import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { IconDotGrid2x3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid2x3";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import { IconPause } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPause";
import { IconPlay } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlay";
import { IconSend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSend";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { PromptQueue, QueuedPrompt, Repository } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { useQueueDrag } from "../model/use-queue-drag";
import { mentionedText, unmentionedAttachments } from "./UserMessageText";

export const steerUnsupported = "This agent can't take messages mid-response.";

function preview(queued: QueuedPrompt, repositories: ReadonlyArray<Repository>): ReactNode[] {
  const { mentions, attachments } = queued.context;
  const unmentioned = unmentionedAttachments(queued.context).length;

  const parts = mentionedText({ attachments, text: queued.prompt, mentions, repositories });

  if (unmentioned > 0)
    parts.push(` (${unmentioned} ${unmentioned === 1 ? "attachment" : "attachments"})`);

  return parts;
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "message" : "messages"}`;
}

export function QueuedPrompts({
  threadId,
  conversationId,
  queue,
  repositories,
  active,
  canSteer,
  disabled,
}: {
  threadId: string;
  conversationId: string;
  queue: PromptQueue | undefined;
  repositories: ReadonlyArray<Repository>;
  active: boolean;
  canSteer: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const [open, setOpen] = useState(true);
  const mounted = useRef(true);
  const prompts = queue?.prompts ?? [];
  const count = useRef(prompts.length);
  const drag = useQueueDrag(
    prompts.map((queued) => queued.id),
    disabled,
    (promptId, toIndex) =>
      void act(promptId, () =>
        desktop.moveQueuedPrompt(threadId, conversationId, promptId, toIndex),
      ),
  );

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setError(undefined);
    setAnnouncement("");
    count.current = prompts.length;
  }, [threadId, conversationId]);

  useEffect(() => {
    if (prompts.length > count.current)
      setAnnouncement(`Queued. ${countLabel(prompts.length)} waiting.`);
    else if (prompts.length < count.current)
      setAnnouncement(
        prompts.length ? `${countLabel(prompts.length)} waiting.` : "No messages waiting.",
      );

    count.current = prompts.length;
  }, [prompts.length]);

  async function act(pendingKey: string, work: () => Promise<void>) {
    if (pending) return;
    setPending(pendingKey);
    setError(undefined);

    try {
      await work();
    } catch (cause) {
      if (mounted.current) setError(userMessage(cause));
    } finally {
      if (mounted.current) setPending(undefined);
    }
  }

  async function steerQueued(promptId: string) {
    const delivery = await desktop.steerQueuedPrompt(threadId, conversationId, promptId);

    if (mounted.current)
      setAnnouncement(delivery === "steered" ? "Steered into the current response." : "Sent.");
  }

  const steerReason = active && !canSteer ? steerUnsupported : undefined;
  const sendHint = active ? "Send into the current response" : "Send this message now";
  const paused = queue?.paused === true;

  return (
    <>
      {prompts.length > 0 && (
        <section
          aria-labelledby={`${id}-title`}
          className="mx-6 overflow-hidden rounded-t-2xl border border-b-0 border-border/80 bg-muted/40 dark:border-border dark:bg-input/10"
        >
          <Collapsible open={open} onOpenChange={setOpen}>
            <div className="flex min-w-0 items-center gap-1 pr-1.5 text-xs font-medium text-muted-foreground">
              <CollapsibleTrigger
                render={
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  />
                }
              >
                <IconChevronRight
                  aria-hidden="true"
                  className={`size-3.5 shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
                />
                {paused ? (
                  <IconPause aria-hidden="true" className="size-3.5 shrink-0" />
                ) : (
                  <IconListBullets aria-hidden="true" className="size-3.5 shrink-0" />
                )}
                <span id={`${id}-title`} className="min-w-0 flex-1 truncate">
                  {paused
                    ? `${countLabel(prompts.length)} queued, paused after the run stopped`
                    : `${countLabel(prompts.length)} queued`}
                </span>
              </CollapsibleTrigger>
              {paused && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled || !!pending}
                    onClick={() =>
                      void act("clear", () => desktop.clearQueuedPrompts(threadId, conversationId))
                    }
                  >
                    {pending === "clear" ? (
                      <Spinner aria-hidden="true" />
                    ) : (
                      <IconTrashCan aria-hidden="true" />
                    )}
                    Clear all
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={disabled || !!pending}
                    onClick={() =>
                      void act("resume", () =>
                        desktop.resumeQueuedPrompts(threadId, conversationId),
                      )
                    }
                  >
                    {pending === "resume" ? (
                      <Spinner aria-hidden="true" />
                    ) : (
                      <IconPlay aria-hidden="true" />
                    )}
                    Resume
                  </Button>
                </>
              )}
            </div>
            <CollapsibleContent>
              <ul className="divide-y divide-border/80 border-t border-border/80 dark:divide-border dark:border-border">
                {prompts.map((queued) => {
                  const busy = pending === queued.id;

                  return (
                    <li
                      key={queued.id}
                      className="relative flex min-w-0 items-center gap-1 py-1 pr-1.5 pl-1 before:pointer-events-none before:absolute before:inset-x-1 before:z-10 before:hidden before:h-0.5 before:rounded-full before:bg-primary data-dragging:opacity-50 data-[drop=after]:before:bottom-0 data-[drop=after]:before:block data-[drop=before]:before:top-0 data-[drop=before]:before:block"
                      {...drag.target(queued.id)}
                    >
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Reorder message"
                              className="cursor-grab active:cursor-grabbing"
                              {...drag.handle(queued.id)}
                            />
                          }
                        >
                          <IconDotGrid2x3 aria-hidden="true" />
                        </TooltipTrigger>
                        <TooltipContent>Drag to reorder</TooltipContent>
                      </Tooltip>
                      <span className="min-w-0 flex-1 truncate text-sm" title={queued.prompt}>
                        {preview(queued, repositories)}
                      </span>
                      <Tooltip>
                        <TooltipTrigger render={<span className="inline-flex" />}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            aria-describedby={steerReason ? `${id}-steer-reason` : undefined}
                            disabled={disabled || !!pending || !!steerReason}
                            onClick={() => void act(queued.id, () => steerQueued(queued.id))}
                          >
                            {busy ? (
                              <Spinner aria-hidden="true" />
                            ) : active ? (
                              <IconArrowCornerDownRight aria-hidden="true" />
                            ) : (
                              <IconSend aria-hidden="true" />
                            )}
                            {active ? "Steer" : "Send"}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{steerReason ?? sendHint}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Remove queued message"
                              disabled={disabled || !!pending}
                              onClick={() =>
                                void act(queued.id, () =>
                                  desktop.removeQueuedPrompt(threadId, conversationId, queued.id),
                                )
                              }
                            />
                          }
                        >
                          <IconTrashCan aria-hidden="true" />
                        </TooltipTrigger>
                        <TooltipContent>Remove queued message</TooltipContent>
                      </Tooltip>
                    </li>
                  );
                })}
              </ul>
            </CollapsibleContent>
          </Collapsible>
          <p id={drag.instructionsId} className="sr-only">
            Press Enter or Space to pick up this message, then the Up and Down arrows to move it.
            Press Enter or Space again to drop it, or Escape to cancel.
          </p>
          {steerReason && (
            <span id={`${id}-steer-reason`} className="sr-only">
              {steerReason}
            </span>
          )}
          {error && (
            <p role="alert" className="border-t px-3 py-1.5 text-sm text-destructive">
              {error}
            </p>
          )}
        </section>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <p role="status" aria-label="Queued message movement" className="sr-only">
        {drag.announcement}
      </p>
    </>
  );
}
