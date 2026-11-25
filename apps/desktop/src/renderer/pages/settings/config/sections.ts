import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconBell } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBell";
import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconCircleHalfFill } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleHalfFill";
import { IconDevices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDevices";
import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconKeyboard } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconKeyboard";
import { IconMagicWand } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagicWand";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconPuzzle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPuzzle";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";

export const forgePages = [
  { forge: "github", label: "GitHub", cli: "gh" },
  { forge: "gitlab", label: "GitLab", cli: "glab" },
  { forge: "gitea", label: "Gitea / Codeberg", cli: "tea" },
  { forge: "forgejo", label: "Forgejo", cli: "fj" },
] as const;

export type ForgePage = (typeof forgePages)[number];

export const modelPages = [
  { to: "/settings/models", label: "Defaults" },
  { to: "/settings/models/available", label: "Available models" },
  { to: "/settings/models/connections", label: "API keys & sign-ins" },
] as const;

export const settingsGroups = [
  {
    label: "Preferences",
    items: [
      { to: "/settings/general", label: "General", icon: IconSettingsGear2, submenu: null },
      { to: "/settings/appearance", label: "Appearance", icon: IconCircleHalfFill, submenu: null },
      { to: "/settings/notifications", label: "Notifications", icon: IconBell, submenu: null },
      {
        to: "/settings/keybinds",
        label: "Keyboard shortcuts",
        icon: IconKeyboard,
        submenu: null,
      },
      { to: "/settings/devices", label: "Devices", icon: IconDevices, submenu: null },
    ],
  },
  {
    label: "Agents",
    items: [
      { to: "/settings/agents", label: "Agents", icon: IconAgent, submenu: "agents" },
      { to: "/settings/behavior", label: "Behavior", icon: IconShield, submenu: null },
      { to: "/settings/models", label: "Models", icon: IconBrain, submenu: "models" },
      { to: "/settings/rephrase", label: "Rephrase", icon: IconMagicWand, submenu: null },
    ],
  },
  {
    label: "Capabilities",
    items: [
      { to: "/settings/skills", label: "Skills", icon: IconSparklesTwo, submenu: null },
      { to: "/settings/mcp", label: "MCP servers", icon: IconPlugin1, submenu: null },
      { to: "/settings/extensions", label: "Extensions", icon: IconPuzzle, submenu: null },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/settings/projects", label: "Projects", icon: IconFolders, submenu: "projects" },
      {
        to: "/settings/source-control",
        label: "Source control",
        icon: IconBranch,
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
