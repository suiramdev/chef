import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconContrast } from "@pixilui/icons/react/contrast";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconKey } from "@pixilui/icons/react/key";
import { IconKeyboard } from "@pixilui/icons/react/keyboard";
import { IconNotify } from "@pixilui/icons/react/notify";
import { IconResponsive } from "@pixilui/icons/react/responsive";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconVoiceMode } from "@pixilui/icons/react/voice-mode";

export const forgePages = [
  { forge: "github", label: "GitHub", cli: "gh" },
  { forge: "gitlab", label: "GitLab", cli: "glab" },
  { forge: "gitea", label: "Gitea / Codeberg", cli: "tea" },
  { forge: "forgejo", label: "Forgejo", cli: "fj" },
] as const;

export type ForgePage = (typeof forgePages)[number];

export const settingsGroups = [
  {
    label: "Preferences",
    items: [
      { to: "/settings/general", label: "General", icon: IconSettings, submenu: null },
      { to: "/settings/appearance", label: "Appearance", icon: IconContrast, submenu: null },
      { to: "/settings/notifications", label: "Notifications", icon: IconNotify, submenu: null },
      {
        to: "/settings/keybinds",
        label: "Keyboard shortcuts",
        icon: IconKeyboard,
        submenu: null,
      },
      { to: "/settings/connections", label: "Connections", icon: IconResponsive, submenu: null },
    ],
  },
  {
    label: "Agents",
    items: [
      { to: "/settings/agents", label: "Agents", icon: IconAgent, submenu: "agents" },
      { to: "/settings/behavior", label: "Behavior", icon: IconGuardrail, submenu: null },
      { to: "/settings/credentials", label: "Credentials", icon: IconKey, submenu: null },
      { to: "/settings/models", label: "Models", icon: IconAiBrain, submenu: null },
      { to: "/settings/rephrase", label: "Rephrase", icon: IconEnhance, submenu: null },
      { to: "/settings/voice", label: "Voice", icon: IconVoiceMode, submenu: null },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/settings/projects", label: "Projects", icon: IconFolders, submenu: "projects" },
      {
        to: "/settings/source-control",
        label: "Source control",
        icon: IconGitBranch,
        submenu: "source-control",
      },
      { to: "/settings/archive", label: "Archive", icon: IconArchive, submenu: null },
    ],
  },
] as const;

export type SettingsItem = (typeof settingsGroups)[number]["items"][number];

export const settingsItems: ReadonlyArray<SettingsItem> = settingsGroups.flatMap(
  (group): ReadonlyArray<SettingsItem> => group.items,
);
