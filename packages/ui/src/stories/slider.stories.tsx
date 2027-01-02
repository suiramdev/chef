import { Slider } from "@chef/ui/components/slider";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState, type ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

type SliderArgs = Pick<
  ComponentProps<typeof Slider>,
  "min" | "max" | "step" | "disabled" | "orientation"
>;

function Volume({ min = 0, max = 100, step = 1, disabled, orientation }: SliderArgs) {
  const labelId = useId();
  const [volume, setVolume] = useState(40);

  return (
    <div
      className="flex w-72 flex-col gap-3 data-[orientation=vertical]:h-56"
      data-orientation={orientation}
    >
      <p id={labelId} className="text-body weight-semibold">
        Volume
      </p>
      <Slider
        aria-labelledby={labelId}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        orientation={orientation}
        value={[volume]}
        onValueChange={(value) => setVolume(Array.isArray(value) ? value[0] : value)}
      />
      <p role="status" className="text-body text-muted-foreground">
        Volume: {volume}
      </p>
    </div>
  );
}

function PriceRange() {
  const labelId = useId();
  const [range, setRange] = useState<readonly number[]>([20, 80]);

  return (
    <div className="flex w-72 flex-col gap-3">
      <p id={labelId} className="text-body weight-semibold">
        Price range
      </p>
      <Slider
        aria-labelledby={labelId}
        min={0}
        max={100}
        step={5}
        minStepsBetweenValues={1}
        value={range}
        onValueChange={(value) => setRange(Array.isArray(value) ? value : [value])}
      />
      <p role="status" className="text-body text-muted-foreground">
        ${range[0]} to ${range[1]}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Slider",
  component: Slider,
  render: (args) => <Volume {...args} />,
  args: { min: 0, max: 100, step: 1, disabled: false, orientation: "horizontal" },
  argTypes: {
    min: { control: "number" },
    max: { control: "number" },
    step: { control: "number" },
    disabled: { control: "boolean" },
    orientation: { control: "select", options: ["horizontal", "vertical"] },
    value: { control: false },
    defaultValue: { control: false },
    onValueChange: { control: false },
  },
} satisfies Meta<typeof Slider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Controlled: Story = {
  play: async ({ canvas }) => {
    const slider = canvas.getByRole("slider", { name: "Volume" });
    await expect(slider).toHaveAttribute("aria-valuenow", "40");
    slider.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(slider).toHaveAttribute("aria-valuenow", "41");
    await expect(canvas.getByRole("status")).toHaveTextContent("Volume: 41");
    await userEvent.keyboard("{End}");
    await expect(slider).toHaveAttribute("aria-valuenow", "100");
    await expect(canvas.getByRole("status")).toHaveTextContent("Volume: 100");
    await userEvent.keyboard("{Home}");
    await expect(canvas.getByRole("status")).toHaveTextContent("Volume: 0");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    const slider = canvas.getByRole("slider", { name: "Volume" });
    await expect(slider).toBeDisabled();
    await userEvent.click(slider, { pointerEventsCheck: 0 });
    await userEvent.keyboard("{End}");
    await expect(slider).toHaveAttribute("aria-valuenow", "40");
    await expect(canvas.getByRole("status")).toHaveTextContent("Volume: 40");
  },
};

export const Vertical: Story = { args: { orientation: "vertical" } };

export const Range: Story = { render: () => <PriceRange /> };

const levels = ["Default", "Low", "Medium", "High", "Max"];

function Reasoning() {
  const labelId = useId();
  const [level, setLevel] = useState(2);

  return (
    <div className="flex w-64 flex-col gap-3">
      <p className="flex justify-between text-body">
        <span id={labelId} className="text-muted-foreground">
          Reasoning
        </span>
        <span className="weight-semibold">{levels[level]}</span>
      </p>
      <Slider
        size="lg"
        aria-labelledby={labelId}
        min={0}
        max={levels.length - 1}
        value={[level]}
        getAriaValueText={(_formatted, value) => levels[value] ?? ""}
        onValueChange={(value) => setLevel([value].flat()[0] ?? 0)}
      />
    </div>
  );
}

export const SteppedTall: StoryObj = {
  render: () => <Reasoning />,
  play: async ({ canvas }) => {
    const slider = canvas.getByRole("slider", { name: "Reasoning" });

    await expect(canvas.getAllByText("", { selector: "[data-slot=slider-tick]" })).toHaveLength(5);
    await expect(slider).toHaveAttribute("aria-valuetext", "Medium");

    await userEvent.click(slider);
    await userEvent.keyboard("{ArrowRight}");

    await expect(slider).toHaveAttribute("aria-valuetext", "High");
  },
};
