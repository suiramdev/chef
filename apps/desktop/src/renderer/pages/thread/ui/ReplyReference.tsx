import { IconArrowShareLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareLeft";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import type { MessageReply } from "@chef/domain";
import { Button } from "@chef/ui/components/button";

export function ReplyReference({
  reply,
  author,
  onRemove,
}: {
  reply: MessageReply;
  author: string;
  onRemove?(): void;
}) {
  return (
    <figure
      aria-label={`Replying to ${author}`}
      className="flex w-full min-w-0 items-start gap-2 rounded-lg border border-border bg-muted/50 py-1.5 pr-1.5 pl-2.5 text-xs text-muted-foreground"
    >
      <IconArrowShareLeft aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <figcaption className="font-medium text-foreground">{`Replying to ${author}`}</figcaption>
        <blockquote className="line-clamp-2 break-words whitespace-pre-line">
          {reply.excerpt}
        </blockquote>
      </div>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Remove reply"
          onClick={onRemove}
        >
          <IconCrossMedium aria-hidden="true" />
        </Button>
      )}
    </figure>
  );
}
