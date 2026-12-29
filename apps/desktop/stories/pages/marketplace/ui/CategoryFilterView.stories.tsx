import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  CategoryFilterView,
  CategoryLink,
  CategorySection,
} from "../../../../src/renderer/pages/marketplace/ui/CategoryFilterView";
import {
  EntryRow,
  SkillEntryIcon,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";

const meta = {
  title: "Marketplace/Category filter",
  component: CategoryFilterView,
  args: {
    children: (
      <>
        <CategoryLink section="skills" category={undefined} label="All" count={12} active />
        <CategoryLink section="skills" category="coding" label="Coding" count={8} active={false} />
        <CategoryLink
          section="skills"
          category="writing"
          label="Writing"
          count={4}
          active={false}
        />
      </>
    ),
  },
} satisfies Meta<typeof CategoryFilterView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Categories: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Categories" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: /^All/ })).toHaveAttribute(
      "aria-current",
      "true",
    );

    await expect(canvas.getByRole("link", { name: /^Coding/ })).toHaveAttribute(
      "href",
      "/marketplace/skills?category=coding",
    );
  },
};

const codeReview = (
  <EntryRow
    media={<SkillEntryIcon kind="skill" category="coding" />}
    name="code-review"
    description="Reviews a change for bugs and missing tests."
  />
);

export const PreviewedSection: Story = {
  render: () => (
    <div className="w-3xl">
      <CategorySection section="skills" category="coding" label="Coding" count={8} more>
        {codeReview}
      </CategorySection>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "See all Coding" })).toBeVisible();
  },
};

export const WholeSection: Story = {
  render: () => (
    <div className="w-3xl">
      <CategorySection section="skills" category="coding" label="Coding" count={1} more={false}>
        {codeReview}
      </CategorySection>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link", { name: "See all Coding" })).toBeNull();
  },
};
