import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardGroup,
  CardHeader,
  CardImage,
  CardMedia,
  CardTitle,
} from "@chef/ui/components/card";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconDeploy } from "@pixilui/icons/react/deploy";
import { IconMore } from "@pixilui/icons/react/more";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";

const cover = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect width="320" height="160" fill="url(#g)"/><circle cx="250" cy="40" r="60" fill="#fff" fill-opacity="0.15"/><circle cx="60" cy="150" r="80" fill="#fff" fill-opacity="0.1"/></svg>',
)}`;

const meta = {
  title: "Primitives/Card",
  component: Card,
  args: { size: "default", border: "outlined" },
  argTypes: {
    size: { control: "select", options: ["default", "sm"] },
    border: { control: "inline-radio", options: ["none", "outlined"] },
  },
  render: (args) => (
    <Card {...args} className="w-96">
      <CardHeader>
        <CardTitle>Weekly report</CardTitle>
        <CardDescription>Summary of activity for the week of September 14.</CardDescription>
        <CardAction>
          <WithTooltip label="More options">
            <Button variant="ghost" size="icon-sm" aria-label="More options">
              <IconMore />
            </Button>
          </WithTooltip>
        </CardAction>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-3 gap-4">
          <div>
            <dt className="text-muted-foreground">Missions</dt>
            <dd className="text-title weight-semibold">24</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Completed</dt>
            <dd className="text-title weight-semibold">18</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Overdue</dt>
            <dd className="text-title weight-semibold">2</dd>
          </div>
        </dl>
      </CardContent>
      <CardFooter className="justify-end">
        <div className="flex gap-2">
          <Button variant="outline">Export</Button>
          <Button>View details</Button>
        </div>
      </CardFooter>
    </Card>
  ),
} satisfies Meta<typeof Card>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Report: Story = {};

export const Small: Story = { args: { size: "sm" } };

export const WithCover: Story = {
  render: (args) => (
    <Card {...args} className="w-80">
      <CardImage src={cover} />
      <CardHeader>
        <CardTitle>Design guidelines</CardTitle>
        <CardDescription>Colors, typography and spacing in one place.</CardDescription>
        <CardAction>
          <Badge variant="secondary">Updated</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">
          Shared rules that keep every screen consistent, from buttons to empty states.
        </p>
      </CardContent>
      <CardFooter>
        <Button className="w-full">Open guide</Button>
      </CardFooter>
    </Card>
  ),
};

function MissionPicker() {
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex w-96 flex-col gap-3">
      <CardGroup orientation="inline" border="outlined">
        <Card
          label="Ship the release"
          selected={selected === "ship"}
          onClick={() => setSelected("ship")}
        >
          <CardMedia icon={IconDeploy} />
          <CardHeader>
            <CardTitle>Ship the release</CardTitle>
            <CardDescription>Tag, changelog and notes</CardDescription>
          </CardHeader>
        </Card>
        <Card
          label="Research agents"
          selected={selected === "research"}
          onClick={() => setSelected("research")}
        >
          <CardMedia icon={IconAiBrain} />
          <CardHeader>
            <CardTitle>Research agents</CardTitle>
            <CardDescription>Compare planning loops</CardDescription>
          </CardHeader>
        </Card>
        <Card
          label="Localize the docs"
          selected={selected === "translate"}
          onClick={() => setSelected("translate")}
        >
          <CardMedia icon={IconBrowse} />
          <CardHeader>
            <CardTitle>Localize the docs</CardTitle>
            <CardDescription>Seven languages left</CardDescription>
          </CardHeader>
        </Card>
      </CardGroup>
      <p role="status" className="text-body text-muted-foreground">
        {selected ? `Selected ${selected}` : "Nothing selected"}
      </p>
    </div>
  );
}

export const Group: Story = {
  render: () => <MissionPicker />,
  play: async ({ canvas }) => {
    const research = canvas.getByRole("button", { name: "Research agents" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Nothing selected");
    await userEvent.click(research);
    await expect(research).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected research");
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "Localize the docs" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent("Selected translate");
    await expect(research).not.toHaveAttribute("aria-pressed");
  },
};

function DismissibleDemo() {
  const [open, setOpen] = useState(true);

  return (
    <>
      <p role="status">{open ? "" : "Dismissed"}</p>
      {open && (
        <Card border="outlined" dismissible onDismiss={() => setOpen(false)} className="w-80">
          <CardHeader>
            <CardTitle>Update available</CardTitle>
            <CardDescription>Restart Chef to install version 2.4.</CardDescription>
          </CardHeader>
        </Card>
      )}
    </>
  );
}

export const Dismissible: Story = {
  render: () => <DismissibleDemo />,
  play: async ({ canvas }) => {
    await userEvent.tab();
    const dismiss = canvas.getByRole("button", { name: "Dismiss" });
    await expect(dismiss).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent("Dismissed");
  },
};
