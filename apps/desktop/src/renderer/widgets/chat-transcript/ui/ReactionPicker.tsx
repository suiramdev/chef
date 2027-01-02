import { allReactions, quickReactions } from "@chef/client-runtime/reactions";
import { Button } from "@chef/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@chef/ui/components/popover";
import { ReactionOption, ReactionOptions } from "@chef/ui/components/reactions";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconEmojiAdd } from "@pixilui/icons/react/emoji-add";
import { IconMore } from "@pixilui/icons/react/more";
import { useState } from "react";

export function ReactionPicker({
  open,
  align,
  reacted,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  align: "start" | "end";
  reacted: ReadonlyArray<string>;
  onOpenChange(open: boolean): void;
  onPick(emoji: string): void;
}) {
  const [all, setAll] = useState(false);

  const options = (all ? allReactions : quickReactions).map(({ emoji, label, gesture }, index) => (
    <ReactionOption
      key={emoji}
      emoji={emoji}
      label={label}
      gesture={gesture}
      index={index}
      pressed={reacted.includes(emoji)}
      onPick={() => {
        onOpenChange(false);
        onPick(emoji);
      }}
    />
  ));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setAll(false);
        onOpenChange(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={<Button type="button" variant="ghost" size="icon-xs" aria-label="React" />}
            />
          }
        >
          <IconEmojiAdd aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>React</TooltipContent>
      </Tooltip>
      <PopoverContent align={align} aria-label="Pick a reaction" className="w-auto">
        {all ? (
          <ReactionOptions key="all" label="All emoji" columns={8}>
            {options}
          </ReactionOptions>
        ) : (
          <ReactionOptions key="quick" label="Quick reactions">
            {options}
            <WithTooltip label="More emoji">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="More emoji"
                onClick={() => setAll(true)}
              >
                <IconMore aria-hidden="true" />
              </Button>
            </WithTooltip>
          </ReactionOptions>
        )}
      </PopoverContent>
    </Popover>
  );
}
