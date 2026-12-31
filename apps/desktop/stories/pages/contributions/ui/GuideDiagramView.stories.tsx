import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  CanvasArrowView,
  CanvasBoxView,
  CanvasLifelineView,
  CanvasTextView,
  ComparisonView,
  DiagramBoxView,
  DiagramCanvasView,
  DiagramLinkView,
  DiagramMessageView,
  DiagramStepsView,
  DiagramStepView,
  DiagramView,
} from "../../../../src/renderer/pages/contributions/ui/GuideDiagramView";

const meta = {
  title: "Contributions/Guide diagram",
  component: DiagramView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "How a page picks its theme",
    added: true,
    changed: true,
    children: (
      <DiagramCanvasView width={460} height={64}>
        <CanvasArrowView path="M 172 32 L 286 32" tip={{ x: 286, y: 32 }} heading="right" />
        <CanvasTextView box={{ x: 180, y: 0, width: 96, height: 28 }}>No, or empty</CanvasTextView>
        <CanvasBoxView box={{ x: 0, y: 0, width: 172, height: 64 }}>
          <DiagramBoxView label="Is it a theme we know?" change="added" fill />
        </CanvasBoxView>
        <CanvasBoxView box={{ x: 288, y: 0, width: 172, height: 64 }}>
          <DiagramBoxView label="Use System" detail="Was Light before" change="changed" fill />
        </CanvasBoxView>
      </DiagramCanvasView>
    ),
  },
} satisfies Meta<typeof DiagramView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Flow: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("figure", { name: "How a page picks its theme" })).toBeVisible();
  },
};

export const Narrow: Story = {
  args: {
    children: (
      <DiagramStepsView>
        <DiagramStepView>
          <DiagramBoxView label="Is it a theme we know?" change="added" />
          <DiagramLinkView label="No, or empty" to="Use System" />
        </DiagramStepView>
        <DiagramStepView>
          <DiagramBoxView label="Use System" detail="Was Light before" change="changed" />
        </DiagramStepView>
      </DiagramStepsView>
    ),
  },
};

export const Sequence: Story = {
  args: {
    title: "When the computer switches to dark",
    changed: false,
    children: (
      <DiagramCanvasView width={320} height={90}>
        <CanvasLifelineView x={80} from={0} to={90} />
        <CanvasLifelineView x={240} from={0} to={90} />
        <CanvasArrowView
          path="M 80 50 L 237 50"
          tip={{ x: 237, y: 50 }}
          heading="right"
          change="added"
        />
        <CanvasTextView box={{ x: 90, y: 24, width: 140, height: 18 }} align="middle" solid>
          Sends a change event
        </CanvasTextView>
      </DiagramCanvasView>
    ),
  },
};

export const NarrowSequence: Story = {
  args: {
    title: "When the computer switches to dark",
    changed: false,
    children: (
      <DiagramStepsView>
        <DiagramMessageView from="Computer" to="matchMedia" text="Switches to dark" />
        <DiagramMessageView from="theme.ts" to="theme.ts" text="Reads the choice" change="added" />
      </DiagramStepsView>
    ),
  },
};

export const Comparison: Story = {
  args: {
    title: "What a new visitor sees",
    added: false,
    changed: false,
    children: (
      <ComparisonView
        before={<DiagramBoxView label="Light, always" change="removed" />}
        after={<DiagramBoxView label="Same as the computer" change="added" />}
      />
    ),
  },
};
