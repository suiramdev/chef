import {
  type AgentAvatarId,
  botAvatar,
  chefAgentLabel,
  piAvatar,
  type Bot,
  type Recipient,
} from "@chef/domain";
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

import { AgentAvatarBadge, agentAvatarFor } from "../../../shared/ui/agent-avatar";
import { piRecipient, recipientKey, recipientNames } from "../model/recipients";

// SAFETY: a message goes to one agent picked here; choosing another replaces it, so the menu is a radio group, never a multi-select. The trigger shows the recipient's avatar and name, next to the model button.
export function RecipientPicker({
  recipient,
  bots,
  disabled,
  onRecipientChange,
}: {
  recipient: Recipient;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "title" | "avatar">>;
  disabled: boolean;
  onRecipientChange(recipient: Recipient): void;
}) {
  const [name] = recipientNames([recipient], bots);
  const options: Array<{
    recipient: Recipient;
    name: string;
    title: string;
    avatar: AgentAvatarId;
  }> = [
    { recipient: piRecipient, name: chefAgentLabel, title: "Default agent", avatar: piAvatar },
    ...bots.map((bot) => ({
      recipient: { type: "bot" as const, botId: bot.id },
      name: bot.name,
      title: bot.title,
      avatar: botAvatar(bot),
    })),
  ];

  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={<AgentAvatarBadge avatar={agentAvatarFor(recipient, bots)} className="size-5" />}
        chevron
        disabled={disabled}
        aria-label={`Agent: ${name}`}
        title={`To ${name}`}
      >
        {name}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Send to</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={recipientKey(recipient)}
            onValueChange={(key: string) => {
              const chosen = options.find((option) => recipientKey(option.recipient) === key);

              if (chosen) onRecipientChange(chosen.recipient);
            }}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={recipientKey(option.recipient)}
                value={recipientKey(option.recipient)}
                closeOnClick
              >
                <AgentAvatarBadge avatar={option.avatar} className="size-6" />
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
