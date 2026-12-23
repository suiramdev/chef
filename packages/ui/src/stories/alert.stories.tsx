import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";

const meta = {
  title: "Primitives/Alert",
  component: Alert,
  args: { variant: "default", contrast: "low" },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "info", "success", "warning", "destructive"],
    },
    contrast: { control: "inline-radio", options: ["low", "high"] },
  },
  render: (args) => (
    <Alert {...args} className="w-96">
      {args.variant === "destructive" ? <IconWarning /> : <IconInfo />}
      <AlertTitle>{args.variant === "destructive" ? "Sync failed" : "Update available"}</AlertTitle>
      <AlertDescription>
        {args.variant === "destructive"
          ? "Your latest changes could not be saved. Check your connection and try again."
          : "A new version is ready. Restart the app to apply it."}
      </AlertDescription>
    </Alert>
  ),
} satisfies Meta<typeof Alert>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Destructive: Story = { args: { variant: "destructive" } };

export const WithAction: Story = {
  render: (args) => (
    <Alert {...args} className="w-96">
      <IconInfo />
      <AlertTitle>Draft restored</AlertTitle>
      <AlertDescription>We recovered the text you were writing before closing.</AlertDescription>
      <AlertAction>
        <Button size="xs" variant="outline">
          Discard
        </Button>
      </AlertAction>
    </Alert>
  ),
};

export const TitleOnly: Story = {
  render: (args) => (
    <Alert {...args} className="w-96">
      <IconInfo />
      <AlertTitle>Your preferences have been saved.</AlertTitle>
    </Alert>
  ),
};

const statuses = [
  { variant: "info", title: "Sync paused", description: "Changes sync again once you reconnect." },
  { variant: "success", title: "Workspace ready", description: "Every repository is checked out." },
  {
    variant: "warning",
    title: "Disk almost full",
    description: "Free up space to keep recording.",
  },
  { variant: "destructive", title: "Push rejected", description: "The remote has newer commits." },
] as const;

export const Statuses: Story = {
  render: (args) => (
    <div className="flex w-96 flex-col gap-3">
      {statuses.map((status) => (
        <Alert key={status.variant} {...args} variant={status.variant}>
          <AlertTitle>{status.title}</AlertTitle>
          <AlertDescription>{status.description}</AlertDescription>
        </Alert>
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    const alerts = canvas.getAllByRole("alert");
    await expect(alerts).toHaveLength(statuses.length);

    for (const [index, status] of statuses.entries()) {
      await expect(within(alerts[index]!).getByText(status.title)).toBeVisible();
    }
  },
};

export const HighContrast: Story = { ...Statuses, args: { contrast: "high" } };
