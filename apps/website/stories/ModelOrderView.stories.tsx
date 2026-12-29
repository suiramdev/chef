import type { Meta, StoryObj } from "@storybook/react-vite";

import anthropic from "../src/assets/logos/anthropic.svg";
import openai from "../src/assets/logos/openai.svg";
import openrouter from "../src/assets/logos/openrouter.svg";
import { ModelOrderView, OrderedModelView } from "../src/components/ModelOrderView";

const meta = {
  title: "Model order",
  component: ModelOrderView,
  args: {
    children: (
      <>
        <OrderedModelView
          order={1}
          name="Claude Opus 5.5"
          detail="Anthropic"
          state="Used up"
          logo={anthropic}
        />
        <OrderedModelView
          order={2}
          name="GPT-6.3 Astra"
          detail="OpenAI"
          state="In use"
          logo={openai}
        />
        <OrderedModelView
          order={3}
          name="Claude Sonnet 5.5"
          detail="OpenRouter · billed per use, asks first"
          logo={openrouter}
        />
      </>
    ),
  },
} satisfies Meta<typeof ModelOrderView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
