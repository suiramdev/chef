import { IconArrowCornerDownRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowCornerDownRight";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import { IconPause } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPause";
import { IconPlay } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlay";
import { IconSend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSend";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { PromptQueue, QueuedPrompt } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@chef/ui/components/item";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

export const steerUnsupported = "This agent can't take messages mid-response.";

function preview(queued: QueuedPrompt): string {
  const line = queued.prompt.trim().split("\n", 1)[0] ?? "";
  const files =
    queued.attachments > 0
      ? ` (${queued.attachments} ${queued.attachments === 1 ? "attachment" : "attachments"})`
      : "";

  return `${line}${files}`;
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "message" : "messages"}`;
}

export function QueuedPrompts({
  threadId,
  queue,
  active,
  canSteer,
  disabled,
}: {
  threadId: string;
  queue: PromptQueue | undefined;
  active: boolean;
  canSteer: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const mounted = useRef(true);
  const prompts = queue?.prompts ?? [];
  const count = useRef(prompts.length);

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
  }, [threadId]);

  useEffect(() => {
    if (prompts.length > count.current)
      setAnnouncement(`Queued. ${countLabel(prompts.length)} waiting.`);
    else if (prompts.length < count.current)
      setAnnouncement(
        prompts.length ? `${countLabel(prompts.length)} waiting.` : "No messages waiting.",
      );

    count.current = prompts.length;
  }, [prompts.length]);

  async function act(target: string, action: "steer" | "remove" | "resume" | "clear") {
    if (pending) return;
    setPending(target);
    setError(undefined);

    try {
      if (action === "remove") await desktop.removeQueuedPrompt(threadId, target);
      else if (action === "resume") await desktop.resumeQueuedPrompts(threadId);
      else if (action === "clear") await desktop.clearQueuedPrompts(threadId);
      else {
        const delivery = await desktop.steerQueuedPrompt(threadId, target);

        if (mounted.current)
          setAnnouncement(delivery === "steered" ? "Steered into the current response." : "Sent.");
      }
    } catch (cause) {
      if (mounted.current) setError(userMessage(cause));
    } finally {
      if (mounted.current) setPending(undefined);
    }
  }

  const steerReason = !active ? undefined : canSteer ? undefined : steerUnsupported;
  const sendHint = active ? "Send into the current response" : "Send this message now";
  const paused = queue?.paused === true;

  return (
    <>
      {prompts.length > 0 && (
        <section aria-labelledby={`${id}-title`} className="mb-2 space-y-1.5">
          <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
            {paused ? (
              <IconPause aria-hidden="true" className="size-3.5 shrink-0" />
            ) : (
              <IconListBullets aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <p id={`${id}-title`} className="min-w-0 flex-1 truncate">
              {paused
                ? `${countLabel(prompts.length)} queued, paused after the run stopped`
                : `${countLabel(prompts.length)} queued`}
            </p>
            {paused && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled || !!pending}
                  onClick={() => void act("clear", "clear")}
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
                  onClick={() => void act("resume", "resume")}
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
          <ItemGroup role="list">
            {prompts.map((queued) => {
              const text = preview(queued);
              const busy = pending === queued.id;

              return (
                <Item key={queued.id} role="listitem" variant="outline" size="xs">
                  <ItemContent className="min-w-0">
                    <ItemTitle className="max-w-full">
                      <span className="truncate" title={queued.prompt}>
                        {text}
                      </span>
                    </ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <Tooltip>
                      <TooltipTrigger render={<span className="inline-flex" />}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-describedby={steerReason ? `${id}-steer-reason` : undefined}
                          disabled={disabled || !!pending || !!steerReason}
                          onClick={() => void act(queued.id, "steer")}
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
                            onClick={() => void act(queued.id, "remove")}
                          />
                        }
                      >
                        <IconTrashCan aria-hidden="true" />
                      </TooltipTrigger>
                      <TooltipContent>Remove queued message</TooltipContent>
                    </Tooltip>
                  </ItemActions>
                </Item>
              );
            })}
          </ItemGroup>
          {steerReason && (
            <span id={`${id}-steer-reason`} className="sr-only">
              {steerReason}
            </span>
          )}
          {error && (
            <p role="alert" className="px-1 text-sm text-destructive">
              {error}
            </p>
          )}
        </section>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
