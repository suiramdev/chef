import { Badge } from "@chef/ui/components/badge";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { pluginIcon } from "../config/icons";
import { EntryIcon, EntryRow } from "./MarketplaceLayout";

export function PluginEntryView({
  slug,
  name,
  example,
  summary,
  children,
}: {
  slug: string;
  name: string;
  example: boolean;
  summary: string;
  children: ReactNode;
}) {
  return (
    <EntryRow
      media={<EntryIcon icon={pluginIcon(slug)} />}
      name={name}
      badges={example && <Badge variant="outline">Example</Badge>}
      description={summary}
      link={(label, className) => (
        <Link to="/marketplace/plugins/$slug" params={{ slug }} className={className}>
          {label}
        </Link>
      )}
    >
      {children}
    </EntryRow>
  );
}
