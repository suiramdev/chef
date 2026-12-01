import { IconCircleDashed } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDashed";
import {
  type AgentAvatarId,
  botAvatar,
  noAgentLabel,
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

// SAFETY: a message goes to one agent picked here; choosing another replaces it, so the menu is a radio group, never a multi-select.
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
    avatar: AgentAvatarId | null;
  }> = [
    { recipient: piRecipient, name: noAgentLabel, title: "Chat without a persona", avatar: null },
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
        icon={
          recipient.type === "pi" ? (
            <IconCircleDashed />
          ) : (
            <AgentAvatarBadge avatar={agentAvatarFor(recipient, bots)} className="size-5" />
          )
        }
        chevron
        disabled={disabled}
        aria-label={`Agent: ${name}`}
      >
        {recipient.type === "pi" ? noAgentLabel : `To ${name}`}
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
                {option.avatar ? (
                  <AgentAvatarBadge avatar={option.avatar} className="size-6" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4"
                  >
                    <IconCircleDashed />
                  </span>
                )}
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
