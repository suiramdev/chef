import type { AgentAvatarId } from "@chef/domain";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCompass } from "@pixilui/icons/react/compass";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconInbox } from "@pixilui/icons/react/inbox";
import { IconIssue } from "@pixilui/icons/react/issue";
import { IconNote } from "@pixilui/icons/react/note";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconStore } from "@pixilui/icons/react/store";

import { AgentAvatar } from "../shared/ui/agent-avatar";

const pageIcons = {
  home: IconEdit,
  mission: IconChat,
  issue: IconIssue,
  "pull-request": IconPullRequest,
  inbox: IconInbox,
  drafts: IconNote,
  marketplace: IconStore,
  settings: IconSettings,
  agent: IconAgent,
  unknown: IconCompass,
};

export function PageIconView({
  page,
  avatar,
}: {
  page: keyof typeof pageIcons;
  avatar?: AgentAvatarId;
}) {
  if (avatar) return <AgentAvatar avatar={avatar} className="size-3.5 shrink-0" />;

  const Icon = pageIcons[page];

  return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
}
