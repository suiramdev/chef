import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  CredentialHoldersView,
  CredentialListView,
  CredentialRow,
  CredentialsSettingsView,
  NoCredentials,
} from "../../../../src/renderer/pages/settings/ui/CredentialsSettingsView";

const edit = fn();
const remove = fn();
const add = fn();

const meta = {
  title: "Settings/Credentials",
  component: CredentialsSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    onAdd: fn(),
    children: (
      <CredentialListView label="Credentials">
        <CredentialRow
          label="Stripe API key"
          name="STRIPE_API_KEY"
          holders={<CredentialHoldersView text="Every agent" names={null} />}
          onEdit={edit}
          onDelete={remove}
        />
        <CredentialRow
          label="Staging database"
          name="STAGING_DATABASE_URL"
          holders={<CredentialHoldersView text="2 agents" names="Dev, Reviewer" />}
          onEdit={fn()}
          onDelete={fn()}
        />
      </CredentialListView>
    ),
  },
} satisfies Meta<typeof CredentialsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Credentials: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit Stripe API key" }));
    await expect(edit).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Delete Stripe API key" }));
    await expect(remove).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Add credential" }));
    await expect(args.onAdd).toHaveBeenCalledOnce();
    await userEvent.hover(canvas.getByText("2 agents"));
    await waitFor(() => expect(screen.getByText("Dev, Reviewer")).toBeVisible());
  },
};

export const Empty: Story = {
  args: { onAdd: undefined, children: <NoCredentials onAdd={add} /> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add credential" }));
    await expect(add).toHaveBeenCalledOnce();
  },
};
