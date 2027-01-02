import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  HomePageView,
  NotFoundPageView,
} from "../../../../src/renderer/pages/home/ui/HomePageView";
import {
  NewMissionComposerView,
  ProjectSelectView,
} from "../../../../src/renderer/pages/home/ui/NewMissionComposerView";
import { DitherHero } from "../../../../src/renderer/widgets/dither-hero/ui/DitherHero";

const meta = {
  title: "Home/Home page",
  component: HomePageView,
  parameters: { layout: "fullscreen" },
  args: {
    hero: <DitherHero wallpaper={null} />,
    composer: (
      <NewMissionComposerView
        headline="What’s next"
        inProject={false}
        project={
          <ProjectSelectView
            value={null}
            name={undefined}
            disabled={false}
            errorId={undefined}
            addable={false}
            addDisabled={false}
            onValueChange={() => {}}
            onAdd={() => {}}
          />
        }
        composer={null}
      />
    ),
  },
} satisfies Meta<typeof HomePageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Home: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "New mission" })).toBeInTheDocument();
  },
};

export const NotFound: Story = {
  render: () => (
    <div className="flex min-h-96">
      <NotFoundPageView />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  },
};
