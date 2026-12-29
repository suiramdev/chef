import type { Meta, StoryObj } from "@storybook/react-vite";

import linear from "../src/assets/logos/linear.svg";
import notion from "../src/assets/logos/notion.svg";
import sentry from "../src/assets/logos/sentry.svg";
import { ConnectorsView, ConnectorView } from "../src/components/ConnectorsView";

const meta = {
  title: "Connectors",
  component: ConnectorsView,
  args: {
    children: (
      <>
        <ConnectorView name="Linear" logo={linear} />
        <ConnectorView name="Notion" logo={notion} />
        <ConnectorView name="Sentry" logo={sentry} />
      </>
    ),
  },
} satisfies Meta<typeof ConnectorsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
