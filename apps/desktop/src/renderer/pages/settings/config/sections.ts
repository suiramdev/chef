import { IconCircleHalfFill } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleHalfFill";
import { IconFolders } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolders";
import { IconServer } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconServer";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { IconToolbox } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconToolbox";

export const settingsSections = [
  { to: "/settings/general", label: "General", icon: IconSettingsGear2 },
  { to: "/settings/appearance", label: "Appearance", icon: IconCircleHalfFill },
  { to: "/settings/projects", label: "Projects", icon: IconFolders },
  { to: "/settings/accounts", label: "Agent accounts", icon: IconServer },
  { to: "/settings/forges", label: "Forges", icon: IconServer },
  { to: "/settings/tools", label: "Tools", icon: IconToolbox },
] as const;
