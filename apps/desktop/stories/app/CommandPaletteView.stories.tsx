import { IconArchive } from "@pixilui/icons/react/archive";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconEdit } from "@pixilui/icons/react/edit";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  CommandPaletteGroupView,
  CommandPaletteItemView,
  CommandPaletteMatchView,
  CommandPaletteMessageView,
  CommandPaletteSearchView,
  CommandPaletteStatusView,
  CommandPaletteView,
} from "../../src/renderer/app/CommandPaletteView";

const archive = fn();

const openMessage = fn();

const meta = {
  title: "App/Command palette",
  component: CommandPaletteView,
  subcomponents: {
    CommandPaletteGroupView,
    CommandPaletteItemView,
    CommandPaletteMatchView,
    CommandPaletteMessageView,
    CommandPaletteSearchView,
    CommandPaletteStatusView,
  },
  argTypes: { open: { control: false } },
  args: { open: true, onOpenChange: fn() },
} satisfies Meta<typeof CommandPaletteView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Suggestions: Story = {
  args: {
    children: (
      <CommandPaletteSearchView query="" onQueryChange={fn()}>
        <CommandPaletteGroupView heading="This mission">
          <CommandPaletteItemView
            value="rename"
            label="Rename"
            icon={<IconEdit aria-hidden="true" />}
            onSelect={fn()}
          />
          <CommandPaletteItemView
            value="archive"
            label="Archive"
            icon={<IconArchive aria-hidden="true" />}
            onSelect={archive}
          />
        </CommandPaletteGroupView>
        <CommandPaletteGroupView heading="Missions">
          <CommandPaletteItemView
            value="shelves"
            label="Sort the shelves"
            detail="Pantry"
            icon={<IconChat aria-hidden="true" />}
            onSelect={fn()}
          />
        </CommandPaletteGroupView>
      </CommandPaletteSearchView>
    ),
  },
  play: async () => {
    const field = await screen.findByRole("combobox", { name: "Search commands" });

    await expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(archive).toHaveBeenCalledOnce();
  },
};

export const Messages: Story = {
  args: {
    children: (
      <CommandPaletteSearchView query="saffron" empty={false} onQueryChange={fn()}>
        <CommandPaletteGroupView heading="Messages">
          <CommandPaletteMessageView
            value="supplier"
            excerpt={
              <>
                …we settled on the second <CommandPaletteMatchView>saffron</CommandPaletteMatchView>{" "}
                supplier, because the first one ships only once a month…
              </>
            }
            author="Sous"
            sentAt={{ label: "3w", timestamp: "2026-07-14T09:30:00.000Z" }}
            place="Pick the suppliers · Pantry"
            archived
            icon={<IconChat aria-hidden="true" />}
            onSelect={openMessage}
          />
          <CommandPaletteStatusView>Kitchen wasn’t searched: offline</CommandPaletteStatusView>
        </CommandPaletteGroupView>
      </CommandPaletteSearchView>
    ),
  },
  play: async () => {
    const field = await screen.findByRole("combobox", { name: "Search commands" });
    const result = screen.getByRole("option", { name: /second saffron supplier.*Archived/ });

    await waitFor(() => expect(field).toHaveFocus());
    await expect(result).toHaveTextContent("Sous · 3w · Pick the suppliers · Pantry");
    await expect(screen.getByRole("status")).toHaveTextContent("Kitchen wasn’t searched");
    await userEvent.keyboard("{Enter}");
    await expect(openMessage).toHaveBeenCalledOnce();
  },
};

export const NoResults: Story = {
  args: {
    children: <CommandPaletteSearchView query="forgotten" onQueryChange={fn()} />,
  },
  play: async () => {
    await expect(await screen.findByText("No results for “forgotten”")).toBeInTheDocument();
  },
};
