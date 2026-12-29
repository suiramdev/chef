import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";

function StreamExample() {
  const [complete, setComplete] = useState(false);

  return (
    <div className="grid w-full max-w-xl gap-4">
      <StreamingResponse status={complete ? "complete" : "streaming"} showActions={false}>
        <p>The response arrives as rendered content, without a simulated typing animation.</p>
        {complete ? (
          <>
            <ul>
              <li>Existing content stays in place.</li>
              <li>Links and code remain usable.</li>
            </ul>
            <pre tabIndex={0}>
              <code>{"const answer = await agent.run();"}</code>
            </pre>
          </>
        ) : null}
      </StreamingResponse>
      <Button onClick={() => setComplete(true)} disabled={complete}>
        Deliver final chunk
      </Button>
    </div>
  );
}

const meta = {
  title: "Agents/Streaming Response",
  component: StreamingResponse,
  args: {
    children: <p>A response rendered through the published AgentUI surface.</p>,
    status: "complete",
    showActions: false,
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StreamingResponse>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Streaming: Story = {
  render: () => <StreamExample />,
  play: async ({ canvas }) => {
    const deliver = canvas.getByRole("button", { name: "Deliver final chunk" });
    await userEvent.click(deliver);
    await expect(deliver).toBeDisabled();
    await expect(canvas.getByText("Existing content stays in place.")).toBeVisible();
    await expect(canvas.getByText("const answer = await agent.run();")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Helpful" })).not.toBeInTheDocument();
  },
};
