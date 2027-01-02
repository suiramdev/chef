import {
  AgentExchange,
  AgentExchangeContent,
  AgentExchangeMessage,
  AgentExchangeTrigger,
} from "@chef/ui/components/agent-exchange";
import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Fragment, type ReactNode, useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

function Bot({ color, ink = "#fff" }: { color: string; ink?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect width="20" height="20" rx="10" fill={color} />
      <rect x="5.6" y="7.4" width="2.4" height="3.6" rx="1.2" fill={ink} />
      <rect x="12" y="7.4" width="2.4" height="3.6" rx="1.2" fill={ink} />
    </svg>
  );
}

const longName = "Principal-Release-Coordinator-For-The-Northern-Pantry-Renovation";

type Sender = "lead" | "reviewer" | "coordinator";

const names: Record<Sender, string> = {
  lead: "Lead",
  reviewer: "Reviewer",
  coordinator: longName,
};

function SenderAvatar({ sender }: { sender: Sender }) {
  if (sender === "lead") return <Bot color="#6366f1" />;
  if (sender === "reviewer") return <Bot color="#f59e0b" ink="#3b2304" />;

  return <Bot color="#10b981" ink="#03291c" />;
}

function Sent({
  from,
  to,
  time,
  children,
}: {
  from: Sender;
  to: Sender;
  time: string;
  children: ReactNode;
}) {
  return (
    <AgentExchangeMessage
      avatar={<SenderAvatar sender={from} />}
      sender={names[from]}
      recipient={names[to]}
      time={<time>{time}</time>}
    >
      <p>{children}</p>
    </AgentExchangeMessage>
  );
}

function Exchange({
  label,
  between,
  defaultOpen,
  children,
}: {
  label: string;
  between: Sender[];
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <AgentExchange defaultOpen={defaultOpen}>
      <AgentExchangeTrigger
        avatars={between.map((sender) => (
          <span key={sender}>
            <SenderAvatar sender={sender} />
          </span>
        ))}
      >
        {label}
      </AgentExchangeTrigger>
      <AgentExchangeContent aria-label={label}>{children}</AgentExchangeContent>
    </AgentExchange>
  );
}

function ShortExchange({ defaultOpen }: { defaultOpen?: boolean }) {
  return (
    <Exchange
      label="Lead messaged Reviewer"
      between={["lead", "reviewer"]}
      defaultOpen={defaultOpen}
    >
      <Sent from="lead" to="reviewer" time="10:42">
        Is the pantry hinge safe?
      </Sent>
    </Exchange>
  );
}

function TwelveMessages({ defaultOpen }: { defaultOpen?: boolean }) {
  return (
    <Exchange
      label={`12 messages between Lead and ${longName}`}
      between={["lead", "coordinator"]}
      defaultOpen={defaultOpen}
    >
      {[1, 2, 3, 4, 5, 6].map((round) => (
        <Fragment key={round}>
          <Sent from="lead" to="coordinator" time={`10:${38 + round * 2}`}>
            Round {round}: can you check the shelf brackets against the plan before the carpenter
            arrives tomorrow morning, and say which ones need replacing?
          </Sent>
          <Sent from="coordinator" to="lead" time={`10:${39 + round * 2}`}>
            Round {round}: checked. Brackets 3 and 7 are loose; the rest hold. A long unbroken token
            for wrapping: pantry-shelf-bracket-inventory-revision-2026-final-final-v3.
          </Sent>
        </Fragment>
      ))}
    </Exchange>
  );
}

function LiveExchange() {
  const [replies, setReplies] = useState<string[]>([]);

  return (
    <div className="flex flex-col gap-4">
      <Exchange
        label={
          replies.length === 0
            ? "Lead messaged Reviewer"
            : `${replies.length + 1} messages between Lead and Reviewer`
        }
        between={["lead", "reviewer"]}
      >
        <Sent from="lead" to="reviewer" time="10:42">
          Is the pantry hinge safe?
        </Sent>
        {replies.map((reply, index) => (
          <Sent
            key={reply}
            from={index % 2 === 0 ? "reviewer" : "lead"}
            to={index % 2 === 0 ? "lead" : "reviewer"}
            time={`10:${44 + index}`}
          >
            {reply}
          </Sent>
        ))}
      </Exchange>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => setReplies((current) => [...current, `Reply ${current.length + 2}`])}
      >
        Deliver a message
      </Button>
    </div>
  );
}

const meta = {
  title: "Agents/Agent Exchange",
  component: AgentExchange,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Messages agents send each other, folded into one line in a chat: the avatars of the agents involved and a short summary. Clicking the line, or pressing Enter or Space on it, opens every message in place with its sender, recipient and time; focus stays on the line.",
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-2xl py-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AgentExchange>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {
  render: () => <ShortExchange />,
  play: async ({ canvas }) => {
    const line = canvas.getByRole("button", { name: "Lead messaged Reviewer" });

    await expect(line).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("Is the pantry hinge safe?")).not.toBeInTheDocument();

    await userEvent.click(line);
    await expect(line).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(canvas.getByText("Is the pantry hinge safe?")).toBeVisible());
    await expect(line).toHaveFocus();
  },
};

export const Expanded: Story = {
  render: () => <ShortExchange defaultOpen />,
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Lead messaged Reviewer" });

    await expect(list).toHaveTextContent("Lead");
    await expect(list).toHaveTextContent("to");
    await expect(list).toHaveTextContent("Reviewer");
    await expect(list).toHaveTextContent("10:42");
  },
};

export const LongExchange: Story = {
  render: () => <TwelveMessages />,
  play: async ({ canvas }) => {
    const name = `12 messages between Lead and ${longName}`;
    const line = canvas.getByRole("button", { name });

    await expect(line).toHaveAttribute("aria-expanded", "false");

    line.focus();
    await userEvent.keyboard("{Enter}");
    await expect(line).toHaveAttribute("aria-expanded", "true");

    const messages = await canvas.findAllByRole("listitem");
    await expect(messages).toHaveLength(12);
    await expect(line).toHaveFocus();

    await userEvent.keyboard(" ");
    await expect(line).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(canvas.queryAllByRole("listitem")).toHaveLength(0));
  },
};

export const LongExchangeExpanded: Story = {
  render: () => <TwelveMessages defaultOpen />,
};

export const Live: Story = {
  render: () => <LiveExchange />,
  play: async ({ canvas }) => {
    const deliver = canvas.getByRole("button", { name: "Deliver a message" });

    await userEvent.click(deliver);

    const line = canvas.getByRole("button", { name: "2 messages between Lead and Reviewer" });

    await expect(line).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(line);
    await expect(line).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(deliver);

    await expect(
      canvas.getByRole("button", { name: "3 messages between Lead and Reviewer" }),
    ).toHaveAttribute("aria-expanded", "true");

    await waitFor(() => expect(canvas.getAllByRole("listitem")).toHaveLength(3));
  },
};
