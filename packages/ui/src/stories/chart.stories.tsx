import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@chef/ui/components/chart";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps, ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
} from "recharts";
import { expect, userEvent } from "storybook/test";

const powers = Array.from({ length: 6 }, (_, index) => {
  const n = index + 1;

  return { n: `n = ${n}`, square: n ** 2, cube: n ** 3 };
});

const powersConfig = {
  square: { label: "Square", color: "var(--chart-1)" },
  cube: { label: "Cube", color: "var(--chart-2)" },
} satisfies ChartConfig;

const hundred = Array.from({ length: 100 }, (_, index) => index + 1);

const smallestFactor = (n: number) => [2, 3, 5, 7].find((prime) => n % prime === 0);

const factors = [2, 3, 5, 7, undefined].map((prime) => {
  const factor = prime === undefined ? "none" : `by${prime}`;

  return {
    factor,
    count: hundred.filter((n) => smallestFactor(n) === prime).length,
    fill: `var(--color-${factor})`,
  };
});

const factorsConfig = {
  count: { label: "Numbers" },
  by2: { label: "2", color: "var(--chart-1)" },
  by3: { label: "3", color: "var(--chart-2)" },
  by5: { label: "5", color: "var(--chart-3)" },
  by7: { label: "7", color: "var(--chart-4)" },
  none: { label: "None", color: "var(--chart-5)" },
} satisfies ChartConfig;

type TooltipArgs = Pick<ComponentProps<typeof ChartTooltipContent>, "indicator" | "hideLabel">;

function ChartFigure({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <figure className="flex flex-col gap-2">
      <figcaption>
        <p className="weight-semibold">{title}</p>
        <p className="text-body text-muted-foreground">{description}</p>
      </figcaption>
      {children}
    </figure>
  );
}

const meta = {
  title: "Primitives/Chart",
  component: ChartTooltipContent,
  args: { indicator: "dot", hideLabel: false },
  argTypes: {
    indicator: { control: "inline-radio", options: ["dot", "line", "dashed"] },
    hideLabel: { control: "boolean" },
  },
  render: ({ indicator, hideLabel }: TooltipArgs) => (
    <ChartFigure title="Squares and cubes" description="The square and the cube of 1 to 6.">
      <ChartContainer config={powersConfig} className="h-64 w-lg">
        <BarChart
          accessibilityLayer
          data={powers}
          title="Squares and cubes"
          desc="The square and the cube of 1 to 6."
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="n"
            tickLine={false}
            axisLine={false}
            tickMargin={10}
            tickFormatter={(value: string) => value.slice(4)}
          />
          <ChartTooltip
            content={<ChartTooltipContent indicator={indicator} hideLabel={hideLabel} />}
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="square" fill="var(--color-square)" radius={4} />
          <Bar dataKey="cube" fill="var(--color-cube)" radius={4} />
        </BarChart>
      </ChartContainer>
    </ChartFigure>
  ),
} satisfies Meta<typeof ChartTooltipContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const BarPowers: Story = {
  play: async ({ canvas }) => {
    const chart = canvas.getByRole("application", { name: "Squares and cubes" });
    await expect(canvas.getByText("Square")).toBeVisible();
    await expect(canvas.getByText("Cube")).toBeVisible();
    await expect(canvas.queryByText("n = 2")).not.toBeInTheDocument();

    await userEvent.tab();
    await expect(chart).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await canvas.findByText("n = 2")).toBeVisible();

    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
    await expect(await canvas.findByText("n = 6")).toBeVisible();
    await expect(canvas.getByText("36")).toBeVisible();
    await expect(canvas.getByText("216")).toBeVisible();
  },
};

export const LinePowers: Story = {
  args: { indicator: "line" },
  render: ({ indicator, hideLabel }: TooltipArgs) => (
    <ChartFigure title="Growth of powers" description="The square and the cube of 1 to 6.">
      <ChartContainer config={powersConfig} className="h-64 w-lg">
        <LineChart
          accessibilityLayer
          data={powers}
          margin={{ left: 12, right: 12 }}
          title="Growth of powers"
          desc="The square and the cube of 1 to 6."
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="n"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(value: string) => value.slice(4)}
          />
          <ChartTooltip
            content={<ChartTooltipContent indicator={indicator} hideLabel={hideLabel} />}
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Line
            dataKey="square"
            type="monotone"
            stroke="var(--color-square)"
            strokeWidth={2}
            dot={false}
          />
          <Line
            dataKey="cube"
            type="monotone"
            stroke="var(--color-cube)"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ChartContainer>
    </ChartFigure>
  ),
};

export const StackedArea: Story = {
  args: { indicator: "dashed" },
  render: ({ indicator, hideLabel }: TooltipArgs) => (
    <ChartFigure title="Sum of powers" description="The square and the cube of 1 to 6, stacked.">
      <ChartContainer config={powersConfig} className="h-64 w-lg">
        <AreaChart
          accessibilityLayer
          data={powers}
          margin={{ left: 12, right: 12 }}
          title="Sum of powers"
          desc="The square and the cube of 1 to 6, stacked."
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="n"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(value: string) => value.slice(4)}
          />
          <ChartTooltip
            content={<ChartTooltipContent indicator={indicator} hideLabel={hideLabel} />}
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Area
            dataKey="cube"
            type="natural"
            stackId="powers"
            fill="var(--color-cube)"
            fillOpacity={0.4}
            stroke="var(--color-cube)"
          />
          <Area
            dataKey="square"
            type="natural"
            stackId="powers"
            fill="var(--color-square)"
            fillOpacity={0.4}
            stroke="var(--color-square)"
          />
        </AreaChart>
      </ChartContainer>
    </ChartFigure>
  ),
};

export const DivisorShare: Story = {
  args: { hideLabel: true },
  render: ({ indicator, hideLabel }: TooltipArgs) => (
    <ChartFigure
      title="Smallest divisor"
      description="The numbers from 1 to 100, by the smallest of 2, 3, 5 and 7 that divides them."
    >
      <ChartContainer config={factorsConfig} className="h-72 w-sm">
        <PieChart
          title="Smallest divisor"
          desc="The numbers from 1 to 100, by the smallest of 2, 3, 5 and 7 that divides them."
        >
          <ChartTooltip
            content={
              <ChartTooltipContent indicator={indicator} hideLabel={hideLabel} nameKey="factor" />
            }
          />
          <ChartLegend content={<ChartLegendContent nameKey="factor" />} />
          <Pie data={factors} dataKey="count" nameKey="factor" innerRadius={50} />
        </PieChart>
      </ChartContainer>
    </ChartFigure>
  ),
};

const ramp = [
  "bg-chart-ramp-0",
  "bg-chart-ramp-1",
  "bg-chart-ramp-2",
  "bg-chart-ramp-3",
  "bg-chart-ramp-4",
];

function RampSwatches({ label }: { label: string }) {
  return (
    <div role="img" aria-label={label} className="flex gap-1 bg-background p-4">
      {ramp.map((swatch) => (
        <span key={swatch} className={`size-6 rounded-sm ${swatch}`} />
      ))}
    </div>
  );
}

function paintedPixel(colors: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d")!;

  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }

  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;

  return { red, green, blue, luminance: 0.2126 * red + 0.7152 * green + 0.0722 * blue };
}

export const Ramp: Story = {
  render: () => (
    <div className="flex flex-col">
      <RampSwatches label="Light ramp" />
      <div className="dark">
        <RampSwatches label="Dark ramp" />
      </div>
    </div>
  ),
  play: async ({ canvas }) => {
    for (const label of ["Light ramp", "Dark ramp"]) {
      const strip = canvas.getByRole("img", { name: label });
      const background = getComputedStyle(strip).backgroundColor;
      const page = paintedPixel([background]);
      const levels = Array.from(strip.children, (swatch) =>
        paintedPixel([background, getComputedStyle(swatch).backgroundColor]),
      );

      const contrast = levels.map((level) => Math.abs(level.luminance - page.luminance));

      await expect(contrast).toEqual([...contrast].sort((left, right) => left - right));
      await expect(new Set(contrast).size).toBe(ramp.length);

      for (const { red, green, blue } of levels.slice(1))
        await expect(blue > green && green > red).toBe(true);
    }
  },
};
