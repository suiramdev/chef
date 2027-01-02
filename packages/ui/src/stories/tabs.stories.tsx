import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

type TabsStoryArgs = ComponentProps<typeof Tabs> & Pick<ComponentProps<typeof TabsList>, "variant">;

function AccountSettings({ variant, ...args }: TabsStoryArgs) {
  return (
    <Tabs {...args} defaultValue="profile" className="w-96">
      <TabsList variant={variant} aria-label="Account settings">
        <TabsTrigger value="profile">Profile</TabsTrigger>
        <TabsTrigger value="password">Password</TabsTrigger>
        <TabsTrigger value="billing" disabled>
          Billing
        </TabsTrigger>
      </TabsList>
      <TabsContent value="profile">
        <div className="rounded-control border p-4">
          <p>Your name and email address are visible to your team.</p>
        </div>
      </TabsContent>
      <TabsContent value="password">
        <div className="rounded-control border p-4">
          <p>Choose a password with at least 12 characters.</p>
        </div>
      </TabsContent>
      <TabsContent value="billing">
        <div className="rounded-control border p-4">
          <p>Invoices are sent on the first day of each month.</p>
        </div>
      </TabsContent>
    </Tabs>
  );
}

const meta = {
  title: "Primitives/Tabs",
  component: Tabs,
  render: (args) => <AccountSettings {...args} />,
  args: { orientation: "horizontal", variant: "default" },
  argTypes: {
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
    variant: { control: "inline-radio", options: ["default", "line"] },
    value: { control: false },
    defaultValue: { control: false },
    onValueChange: { control: false },
  },
} satisfies Meta<TabsStoryArgs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Settings: Story = {
  play: async ({ canvas }) => {
    const profile = canvas.getByRole("tab", { name: "Profile" });
    const password = canvas.getByRole("tab", { name: "Password" });
    const billing = canvas.getByRole("tab", { name: "Billing" });

    await expect(profile).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Profile" })).toHaveTextContent(
      "visible to your team",
    );

    await userEvent.click(password);
    await expect(password).toHaveAttribute("aria-selected", "true");
    await expect(profile).toHaveAttribute("aria-selected", "false");
    await expect(canvas.getByRole("tabpanel", { name: "Password" })).toHaveTextContent(
      "at least 12 characters",
    );

    await waitFor(() =>
      expect(canvas.queryByRole("tabpanel", { name: "Profile" })).not.toBeInTheDocument(),
    );

    await userEvent.keyboard("{ArrowLeft}");
    await expect(profile).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(profile).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Profile" })).toBeVisible();
    await waitFor(() =>
      expect(canvas.queryByRole("tabpanel", { name: "Password" })).not.toBeInTheDocument(),
    );

    await userEvent.click(billing, { pointerEventsCheck: 0 });
    await expect(billing).toHaveAttribute("aria-selected", "false");
    await expect(profile).toHaveAttribute("aria-selected", "true");
    await expect(canvas.queryByRole("tabpanel", { name: "Billing" })).not.toBeInTheDocument();
  },
};

export const Line: Story = {
  args: { variant: "line" },
  play: async ({ canvas }) => {
    const password = canvas.getByRole("tab", { name: "Password" });
    await userEvent.click(password);
    await expect(password).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Password" })).toBeVisible();
  },
};

export const Vertical: Story = {
  args: { orientation: "vertical" },
  play: async ({ canvas }) => {
    const profile = canvas.getByRole("tab", { name: "Profile" });
    const password = canvas.getByRole("tab", { name: "Password" });
    await expect(canvas.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    await userEvent.click(profile);
    await userEvent.keyboard("{ArrowDown}");
    await expect(password).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect(password).toHaveAttribute("aria-selected", "true");
    await expect(canvas.getByRole("tabpanel", { name: "Password" })).toBeVisible();
  },
};
