import {
  type AgentAvatarId,
  botAvatar,
  defaultAgentName,
  piAvatar,
  type Bot,
  type Recipient,
} from "@chef/domain";
import { ComposerControl } from "@chef/ui/components/composer";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { nameList, piRecipient, recipientKey, recipientNames } from "../model/recipients";

// SAFETY: the composer's "To" control. It shows who the next message is for and lets the user add or remove agents; removing the last one goes back to Pi.
export function RecipientPicker({
  recipients,
  bots,
  disabled,
  onRecipientsChange,
}: {
  recipients: ReadonlyArray<Recipient>;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "title" | "avatar">>;
  disabled: boolean;
  onRecipientsChange(recipients: Recipient[]): void;
}) {
  const names = nameList(recipientNames(recipients, bots));
  const chosen = new Set(recipients.map(recipientKey));
  const options: Array<{
    recipient: Recipient;
    name: string;
    title: string;
    avatar: AgentAvatarId;
  }> = [
    { recipient: piRecipient, name: defaultAgentName, title: "Default agent", avatar: piAvatar },
    ...bots.map((bot) => ({
      recipient: { type: "bot" as const, botId: bot.id },
      name: bot.name,
      title: bot.title,
      avatar: botAvatar(bot),
    })),
  ];

  const lead = recipients[0] ?? piRecipient;
  const leadAvatar =
    lead.type === "pi"
      ? piAvatar
      : botAvatar(bots.find((bot) => bot.id === lead.botId) ?? { id: lead.botId, avatar: null });

  const toggle = (recipient: Recipient, checked: boolean) => {
    const next = checked
      ? [...recipients, recipient]
      : recipients.filter((item) => recipientKey(item) !== recipientKey(recipient));

    onRecipientsChange(next.length ? next : [piRecipient]);
  };

  return (
    <DropdownMenu>
      <ComposerControl
        render={<DropdownMenuTrigger />}
        icon={<AgentAvatarBadge avatar={leadAvatar} className="size-5" />}
        chevron
        disabled={disabled}
        aria-label={`Message to ${names}`}
      >
        {`To ${names}`}
      </ComposerControl>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Send to</DropdownMenuLabel>
          {options.map(({ recipient, name, title, avatar }) => (
            <DropdownMenuCheckboxItem
              key={recipientKey(recipient)}
              checked={chosen.has(recipientKey(recipient))}
              onCheckedChange={(checked) => toggle(recipient, checked)}
            >
              <AgentAvatarBadge avatar={avatar} className="size-6" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{name}</span>
                <span className="truncate text-xs text-muted-foreground">{title}</span>
              </span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
