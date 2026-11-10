import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconCircleHalfFill } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleHalfFill";
import { IconDevices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDevices";
import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconKeyboard } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconKeyboard";
import { IconMagicWand } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagicWand";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconPuzzle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPuzzle";
import { IconServer } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconServer";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";

export const settingsSections = [
  { to: "/settings/general", label: "General", icon: IconSettingsGear2 },
  { to: "/settings/devices", label: "Devices", icon: IconDevices },
  { to: "/settings/appearance", label: "Appearance", icon: IconCircleHalfFill },
  { to: "/settings/keybinds", label: "Keyboard shortcuts", icon: IconKeyboard },
  { to: "/settings/projects", label: "Projects", icon: IconFolders },
  { to: "/settings/accounts", label: "Provider", icon: IconServer },
  { to: "/settings/rephrase", label: "Rephrase", icon: IconMagicWand },
  { to: "/settings/skills", label: "Skills", icon: IconSparklesTwo },
  { to: "/settings/mcp", label: "MCP", icon: IconPlugin1 },
  { to: "/settings/extensions", label: "Extensions", icon: IconPuzzle },
  { to: "/settings/forges", label: "Source Control", icon: IconBranch },
  { to: "/settings/archived", label: "Archived missions", icon: IconArchive },
] as const;
