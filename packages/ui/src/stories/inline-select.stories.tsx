import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectValue,
} from "@chef/ui/components/select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const projects: Record<string, string> = {
  chef: "Chef",
  storefront: "Storefront",
  "billing-service": "Billing service",
};

function ProjectItems() {
  return (
    <>
      <SelectItem value="chef">Chef</SelectItem>
      <SelectItem value="storefront">Storefront</SelectItem>
      <SelectItem value="billing-service">Billing service</SelectItem>
    </>
  );
}

function Headline({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState<string | null>("chef");

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">
        What are we cooking today in{" "}
        <Select items={projects} value={value} onValueChange={setValue} disabled={disabled}>
          <InlineSelectTrigger aria-label="Project">
            <SelectValue placeholder="a Project" />
          </InlineSelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false} sideOffset={8}>
            <ProjectItems />
          </SelectContent>
        </Select>{" "}
        ?
      </h1>
      <p role="status" className="text-sm text-muted-foreground">
        Project: {value ? projects[value] : "none"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Inline Select",
  component: Headline,
  args: { disabled: false },
  argTypes: { disabled: { control: "boolean" } },
} satisfies Meta<typeof Headline>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Headline_: Story = {
  name: "Headline",
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Project" });
    await expect(trigger).toHaveTextContent("Chef");

    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await body.findByRole("listbox");
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"));

    await userEvent.click(body.getByRole("option", { name: "Storefront" }));

    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(trigger).toHaveTextContent("Storefront");
    await expect(canvas.getByRole("status")).toHaveTextContent("Project: Storefront");
    await expect(trigger).toHaveFocus();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Project" })).toBeDisabled();
  },
};

const servers: Record<string, string> = {
  local: "This computer",
  kitchen: "Kitchen",
  attic: "Attic",
};

function ServerItem({ value, status }: { value: string; status: "Connected" | "Offline" }) {
  return (
    <SelectItem value={value} disabled={status === "Offline"}>
      <span className="truncate">{servers[value]}</span>
      <span className="ml-auto pl-4 text-xs">{status}</span>
    </SelectItem>
  );
}

function ServerHeadline() {
  const [server, setServer] = useState<string | null>("local");
  const [project, setProject] = useState<string | null>("chef");
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">
        What are we cooking today on{" "}
        <Select items={servers} value={server} onValueChange={setServer}>
          <InlineSelectTrigger aria-label="Server">
            <SelectValue />
          </InlineSelectTrigger>
          <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
            <ServerItem value="local" status="Connected" />
            <ServerItem value="kitchen" status="Connected" />
            <ServerItem value="attic" status="Offline" />
          </SelectContent>
        </Select>{" "}
        in{" "}
        <Select
          items={projects}
          value={project}
          onValueChange={(value) => {
            if (value === "add-project") setAdding(true);
            else setProject(value);
          }}
        >
          <InlineSelectTrigger aria-label="Project">
            <SelectValue />
          </InlineSelectTrigger>
          <SelectContent align="center" alignItemWithTrigger={false} sideOffset={8}>
            <ProjectItems />
            <SelectSeparator />
            <SelectItem value="add-project">Add a project</SelectItem>
          </SelectContent>
        </Select>{" "}
        ?
      </h1>
      <p role="status" className="text-sm text-muted-foreground">
        {adding ? "Adding a project" : "Picking a project"}
      </p>
    </div>
  );
}

export const ServerThenProject: Story = {
  render: () => <ServerHeadline />,
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const server = canvas.getByRole("combobox", { name: "Server" });
    const project = canvas.getByRole("combobox", { name: "Project" });

    await userEvent.click(server);
    await expect(await body.findByRole("option", { name: /^Attic/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(body.getByRole("option", { name: /^Kitchen/ }));
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(server).toHaveTextContent(/^Kitchen$/);

    await userEvent.click(project);
    await userEvent.click(await body.findByRole("option", { name: "Add a project" }));
    await waitFor(() => expect(body.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(project).toHaveTextContent("Chef");
    await expect(canvas.getByRole("status")).toHaveTextContent("Adding a project");
  },
};
