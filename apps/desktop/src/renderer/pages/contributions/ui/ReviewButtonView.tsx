import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@chef/ui/components/popover";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconComments } from "@pixilui/icons/react/comments";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { useRef, type ReactNode } from "react";

export function ReviewButtonView({
  label,
  ai,
  opensPanel,
  open,
  panelLabel,
  children,
  onOpenChange,
  onGo,
  onManual,
  onAiReview,
}: {
  label: string;
  ai: boolean;
  opensPanel: boolean;
  open: boolean;
  panelLabel: string;
  children: ReactNode;
  onOpenChange(open: boolean): void;
  onGo(): void;
  onManual?(): void;
  onAiReview?(): void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const content = (
    <>
      {ai && <IconAi aria-hidden="true" />}
      {label}
    </>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <ButtonGroup ref={group} aria-label="Review">
        {opensPanel ? (
          <PopoverTrigger render={<Button />}>{content}</PopoverTrigger>
        ) : (
          <Button onClick={onGo}>{content}</Button>
        )}
        {(onManual || onAiReview) && (
          <DropdownMenu>
            <WithTooltip label="More ways to review">
              <DropdownMenuTrigger render={<Button size="icon" aria-label="More ways to review" />}>
                <IconDisclosure aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-56">
              {onAiReview && (
                <DropdownMenuItem onClick={onAiReview}>
                  <IconAi aria-hidden="true" />
                  AI review…
                </DropdownMenuItem>
              )}
              {onManual && (
                <DropdownMenuItem onClick={onManual}>
                  <IconComments aria-hidden="true" />
                  Review manually
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ButtonGroup>
      <PopoverContent align="end" anchor={group} aria-label={panelLabel} className="w-96">
        {children}
      </PopoverContent>
    </Popover>
  );
}
