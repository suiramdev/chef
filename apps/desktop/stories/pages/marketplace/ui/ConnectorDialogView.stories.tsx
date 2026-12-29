import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  CommandFields,
  ConnectorDialogView,
  ConnectorFormView,
  SecretRowsView,
  SecretRowView,
  UrlField,
} from "../../../../src/renderer/pages/marketplace/ui/ConnectorDialogView";

const addVariable = fn();

const removeVariable = fn();

const meta = {
  title: "Marketplace/Connector dialog",
  component: ConnectorFormView,
  decorators: [
    (Story) => (
      <ConnectorDialogView open onOpenChange={fn()}>
        <Story />
      </ConnectorDialogView>
    ),
  ],
  args: {
    id: "connector",
    server: undefined,
    marketplace: false,
    name: "",
    nameProblem: undefined,
    onNameChange: fn(),
    description: "",
    descriptionLimit: 200,
    onDescriptionChange: fn(),
    transport: "stdio",
    onTransportChange: fn(),
    exposure: "codemode",
    onExposureChange: fn(),
    pending: false,
    error: undefined,
    onCancel: fn(),
    onSubmit: fn(),
    children: (
      <>
        <CommandFields
          id="connector"
          command=""
          commandProblem={undefined}
          onCommandChange={fn()}
          args=""
          onArgsChange={fn()}
          cwd=""
          onCwdChange={fn()}
          pending={false}
        />
        <SecretRowsView kind="env" disabled={false} onAdd={addVariable} />
      </>
    ),
  },
} satisfies Meta<typeof ConnectorFormView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LocalCommand: Story = {
  play: async ({ args }) => {
    await userEvent.type(await screen.findByRole("textbox", { name: "Name" }), "g");
    await expect(args.onNameChange).toHaveBeenCalledWith("g");
    await userEvent.click(screen.getByRole("radio", { name: "Remote server (HTTP)" }));
    await expect(args.onTransportChange).toHaveBeenCalledWith("http");
    await userEvent.click(screen.getByRole("button", { name: "Add variable" }));
    await expect(addVariable).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Add connector" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const EditCommand: Story = {
  args: {
    server: "github",
    name: "github",
    description: "Issues and pull requests on GitHub",
    children: (
      <>
        <CommandFields
          id="connector"
          command="npx"
          commandProblem={undefined}
          onCommandChange={fn()}
          args={"-y\n@modelcontextprotocol/server-github"}
          onArgsChange={fn()}
          cwd=""
          onCwdChange={fn()}
          pending={false}
        />
        <SecretRowsView kind="env" disabled={false} onAdd={fn()}>
          <SecretRowView
            kind="env"
            nameId="saved-name"
            name="GITHUB_TOKEN"
            nameProblem={undefined}
            onNameChange={fn()}
            valueId="saved-value"
            value=""
            valueProblem={undefined}
            onValueChange={fn()}
            saved
            disabled={false}
            onRemove={removeVariable}
          />
        </SecretRowsView>
      </>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Name" })).toBeDisabled();
    await expect(screen.getByPlaceholderText("Saved value is kept")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove GITHUB_TOKEN" }));
    await expect(removeVariable).toHaveBeenCalledOnce();
  },
};

export const EditRemoteServer: Story = {
  args: {
    server: "figma",
    marketplace: true,
    name: "figma",
    transport: "http",
    exposure: "deferred",
    children: (
      <>
        <UrlField
          id="connector"
          url="https://example.com/mcp"
          problem={undefined}
          onUrlChange={fn()}
          pending={false}
        />
        <SecretRowsView kind="headers" disabled={false} onAdd={fn()} />
      </>
    ),
  },
  play: async () => {
    await expect(await screen.findByText(/Chef no longer updates it/)).toBeInTheDocument();
    await expect(screen.getByRole("textbox", { name: "URL" })).toHaveValue(
      "https://example.com/mcp",
    );
  },
};

export const Invalid: Story = {
  args: {
    name: "my server",
    nameProblem: "Use only letters, numbers, - and _.",
    transport: "http",
    children: (
      <>
        <UrlField
          id="connector"
          url="example.com"
          problem="Enter a URL that starts with https:// or http://."
          onUrlChange={fn()}
          pending={false}
        />
        <SecretRowsView kind="headers" disabled={false} onAdd={fn()}>
          <SecretRowView
            kind="headers"
            nameId="header-name"
            name="Authorization"
            nameProblem={undefined}
            onNameChange={fn()}
            valueId="header-value"
            value=""
            valueProblem="Enter a value."
            onValueChange={fn()}
            saved={false}
            disabled={false}
            onRemove={fn()}
          />
        </SecretRowsView>
      </>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await expect(screen.getByText("Enter a value.")).toBeInTheDocument();
  },
};

export const Saving: Story = {
  args: { name: "github", pending: true },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Add connector" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { name: "github", error: "Chef couldn’t save the connector. Try again." },
};
