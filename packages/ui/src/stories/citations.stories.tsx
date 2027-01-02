import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

import {
  Citation,
  CitationRowView,
  CitationsView,
} from "../components/agentui/components/agents/citations";

function Sources() {
  const [open, setOpen] = useState(false);

  return (
    <CitationsView contentId="sources" count={2} open={open} onOpenChange={setOpen}>
      <div className="mt-1 grid gap-0.5">
        <CitationRowView index={1} title="Release checklist" domain="Storybook" url="#checklist" />
        <CitationRowView index={2} title="Notes from the meeting" />
      </div>
    </CitationsView>
  );
}

const meta = {
  title: "Agents/Citations",
  component: CitationRowView,
  args: { index: 1, title: "Release checklist", domain: "Storybook", url: "#checklist" },
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CitationRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Linked: Story = {};

export const WithoutLink: Story = {
  args: { domain: undefined, url: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link")).toBeNull();
  },
};

export const List: Story = {
  render: () => <Sources />,
  play: async ({ canvas }) => {
    const sources = canvas.getByRole("button", { name: /Sources/ });
    await expect(sources).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("link", { name: /Release checklist/ })).toBeNull();

    await userEvent.click(sources);
    await expect(sources).toHaveAttribute("aria-expanded", "true");
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: /Release checklist/ })).toBeVisible(),
    );
  },
};

export const InText: Story = {
  render: () => (
    <p className="text-body">
      Every release has a thumbnail
      <Citation citationId="checklist" index={1} idPrefix="release" /> and notes.
    </p>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "View citation 1" })).toHaveAttribute(
      "href",
      "#release-checklist",
    );
  },
};
