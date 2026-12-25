import type { MarketplaceConnector } from "@chef/domain";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconCode } from "@pixilui/icons/react/code";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconPackage } from "@pixilui/icons/react/package";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import { IconTheming } from "@pixilui/icons/react/theming";

import atlassianLogo from "../../../../../assets/connectors/atlassian.svg";
import context7Logo from "../../../../../assets/connectors/context7.svg";
import figmaLogo from "../../../../../assets/connectors/figma.svg";
import linearLogo from "../../../../../assets/connectors/linear.svg";
import notionLogo from "../../../../../assets/connectors/notion.svg";
import sentryLogo from "../../../../../assets/connectors/sentry.svg";
import supabaseLogo from "../../../../../assets/connectors/supabase.svg";
import vercelLogo from "../../../../../assets/connectors/vercel.svg";

type Icon = typeof IconPuzzle;

export const packIcon: Icon = IconPackage;

const categoryIcons: ReadonlyMap<string, Icon> = new Map([
  ["coding", IconCode],
  ["design", IconTheming],
  ["writing", IconEdit],
]);

const pluginIcons: ReadonlyMap<string, Icon> = new Map([
  ["chef-claude-bridge", IconAiBrain],
  ["chef-antigravity-bridge", IconAiBrain],
  ["pi-web-access", IconBrowse],
]);

export const skillIcon = (category?: string): Icon =>
  (category !== undefined ? categoryIcons.get(category) : undefined) ?? IconAi;

export const pluginIcon = (slug?: string): Icon =>
  (slug !== undefined ? pluginIcons.get(slug) : undefined) ?? IconPuzzle;

const connectorLogos: ReadonlyMap<string, string> = new Map([
  ["atlassian", atlassianLogo],
  ["context7", context7Logo],
  ["figma", figmaLogo],
  ["linear", linearLogo],
  ["notion", notionLogo],
  ["sentry", sentryLogo],
  ["supabase", supabaseLogo],
  ["vercel", vercelLogo],
]);

export const connectorLogo = (connector: MarketplaceConnector | undefined) =>
  connector && (connector.logo ?? connectorLogos.get(connector.slug));
