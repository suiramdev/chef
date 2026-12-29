import { useState } from "react";

import { type AddedSection, PluginPart, usePluginHost } from "../shared/plugins";
import { PluginSectionFailedView, PluginSectionView } from "./PluginSectionsView";

const closedKey = (section: AddedSection) => `chef.sidebar-section-closed:${section.key}`;

export function PluginSections() {
  const sections = usePluginHost((state) => state.additions.sections.sidebar);

  return sections.map((section) => <PluginSection key={section.key} section={section} />);
}

function PluginSection({ section }: { section: AddedSection }) {
  const [open, setOpen] = useState(() => localStorage.getItem(closedKey(section)) === null);
  const Content = section.component;

  function change(next: boolean) {
    if (next) localStorage.removeItem(closedKey(section));
    else localStorage.setItem(closedKey(section), "yes");

    setOpen(next);
  }

  return (
    <PluginSectionView title={section.title} open={open} onOpenChange={change}>
      <PluginPart
        onFailure={section.onFailure}
        fallback={<PluginSectionFailedView title={section.title} pluginName={section.pluginName} />}
      >
        <Content />
      </PluginPart>
    </PluginSectionView>
  );
}
