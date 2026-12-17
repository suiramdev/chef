import { type Bot, noAgentLabel } from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";

import { ownerKey } from "../model/owner";
import { OwnerIcon } from "./OwnerIcon";

export function OwnerPicker({
  ownerBotId,
  bots,
  disabled,
  onOwnerChange,
}: {
  ownerBotId: string | null;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "title" | "avatar">>;
  disabled: boolean;
  onOwnerChange(ownerBotId: string | null): void;
}) {
  const owner = bots.find((bot) => bot.id === ownerBotId);
  const name = owner?.name ?? noAgentLabel;
  const options = [
    { botId: null, name: noAgentLabel, title: "Answers with no agent persona", owner: undefined },
    ...bots.map((bot) => ({ botId: bot.id, name: bot.name, title: bot.title, owner: bot })),
  ];

  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={<OwnerIcon owner={owner} className="size-5" />}
        chevron
        disabled={disabled}
        aria-label={`Agent: ${name}`}
        title={owner ? `${owner.name} owns this mission` : "No agent owns this mission"}
      >
        {name}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Owner</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={ownerKey(owner?.id ?? null)}
            onValueChange={(key: string) => {
              const chosen = options.find((option) => ownerKey(option.botId) === key);

              if (chosen) onOwnerChange(chosen.botId);
            }}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={ownerKey(option.botId)}
                value={ownerKey(option.botId)}
                closeOnClick
              >
                <OwnerIcon owner={option.owner} className="size-6" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{option.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{option.title}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
