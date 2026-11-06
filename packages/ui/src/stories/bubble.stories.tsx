import { IconHeart } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconHeart";
import { IconThumbsUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconThumbsUp";
import { Bubble, BubbleContent, BubbleGroup, BubbleReactions } from "@chef/ui/components/bubble";
import type { Meta, StoryObj } from "@storybook/react-vite";

const variants = [
  "default",
  "secondary",
  "muted",
  "tinted",
  "outline",
  "ghost",
  "destructive",
] as const;

const meta = {
  title: "Primitives/Bubble",
  component: Bubble,
  args: { variant: "default", align: "start" },
  argTypes: {
    variant: { control: "select", options: variants },
    align: { control: "inline-radio", options: ["start", "end"] },
  },
  render: (args) => (
    <div className="flex w-96 flex-col">
      <Bubble {...args}>
        <BubbleContent>Can you share the agenda before tomorrow's meeting?</BubbleContent>
      </Bubble>
    </div>
  ),
} satisfies Meta<typeof Bubble>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-3">
      {variants.map((variant) => (
        <Bubble key={variant} variant={variant}>
          <BubbleContent>{`A ${variant} bubble.`}</BubbleContent>
        </Bubble>
      ))}
    </div>
  ),
};

export const Exchange: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-4">
      <BubbleGroup>
        <Bubble variant="muted">
          <BubbleContent>Morning! Are we still on for the design review?</BubbleContent>
        </Bubble>
        <Bubble variant="muted">
          <BubbleContent>I moved it to 2:30 PM so everyone can join.</BubbleContent>
        </Bubble>
      </BubbleGroup>
      <BubbleGroup>
        <Bubble align="end">
          <BubbleContent>Works for me. I'll bring the updated mockups.</BubbleContent>
        </Bubble>
        <Bubble align="end" variant="tinted">
          <BubbleContent>See you there.</BubbleContent>
        </Bubble>
      </BubbleGroup>
    </div>
  ),
};

export const WithReactions: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-8 py-6">
      <Bubble variant="secondary">
        <BubbleContent>The release notes are ready for review.</BubbleContent>
        <BubbleReactions>
          <IconThumbsUp className="size-3.5" />
          <span className="text-xs">2</span>
          <span className="sr-only">likes</span>
        </BubbleReactions>
      </Bubble>
      <Bubble align="end">
        <BubbleContent>Thanks, I'll take a look this afternoon.</BubbleContent>
        <BubbleReactions side="top" align="start">
          <IconHeart className="size-3.5" />
          <span className="sr-only">1 heart</span>
        </BubbleReactions>
      </Bubble>
    </div>
  ),
};

export const Suggestions: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-2">
      <Bubble variant="outline">
        <BubbleContent render={<button type="button" />}>Summarize this mission</BubbleContent>
      </Bubble>
      <Bubble variant="outline">
        <BubbleContent render={<button type="button" />}>Draft a reply</BubbleContent>
      </Bubble>
    </div>
  ),
};
