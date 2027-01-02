import { Calendar } from "@chef/ui/components/calendar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { expect, userEvent, waitFor, within } from "storybook/test";

const today = new Date(2026, 8, 10);
const september = new Date(2026, 8, 1);
const weekends = { dayOfWeek: [0, 6] };

function formatDate(date: Date) {
  return date.toLocaleDateString("en-US", { dateStyle: "long" });
}

type CalendarArgs = {
  showOutsideDays?: boolean;
  showWeekNumber?: boolean;
  disableWeekends?: boolean;
};

function DeliveryDate({ showOutsideDays, showWeekNumber, disableWeekends }: CalendarArgs) {
  const [date, setDate] = useState<Date | undefined>(today);

  return (
    <div className="flex flex-col items-start gap-4">
      <div className="w-fit rounded-control border">
        <Calendar
          mode="single"
          today={today}
          defaultMonth={september}
          selected={date}
          onSelect={setDate}
          disabled={disableWeekends ? weekends : undefined}
          showOutsideDays={showOutsideDays}
          showWeekNumber={showWeekNumber}
        />
      </div>
      <p role="status" aria-label="Selected date" className="text-body text-muted-foreground">
        {date ? `Delivery on ${formatDate(date)}` : "No date selected"}
      </p>
    </div>
  );
}

function TripDates() {
  const [range, setRange] = useState<DateRange | undefined>({
    from: new Date(2026, 8, 14),
    to: new Date(2026, 8, 18),
  });

  return (
    <div className="flex flex-col items-start gap-4">
      <div className="w-fit rounded-control border">
        <Calendar
          mode="range"
          today={today}
          defaultMonth={september}
          numberOfMonths={2}
          selected={range}
          onSelect={setRange}
        />
      </div>
      <p role="status" aria-label="Selected range" className="text-body text-muted-foreground">
        {range?.from
          ? `From ${formatDate(range.from)} to ${range.to ? formatDate(range.to) : "…"}`
          : "No range selected"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Calendar",
  component: DeliveryDate,
  args: { showOutsideDays: true, showWeekNumber: false, disableWeekends: true },
  argTypes: {
    showOutsideDays: { control: "boolean" },
    showWeekNumber: { control: "boolean" },
    disableWeekends: { control: "boolean" },
  },
} satisfies Meta<typeof DeliveryDate>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SingleDate: Story = {
  play: async ({ canvas }) => {
    const status = canvas.getByRole("status", { name: "Selected date" });
    await expect(canvas.getByRole("grid", { name: "September 2026" })).toBeVisible();
    await expect(status).toHaveTextContent("Delivery on September 10, 2026");

    await userEvent.click(canvas.getByRole("button", { name: /September 15th, 2026/ }));
    const fifteenth = await canvas.findByRole("button", {
      name: /September 15th, 2026, selected/,
    });

    await expect(fifteenth.closest("[role=gridcell]")).toHaveAttribute("aria-selected", "true");
    await expect(status).toHaveTextContent("Delivery on September 15, 2026");

    const saturday = canvas.getByRole("button", { name: /Saturday, September 19th, 2026/ });
    await expect(saturday).toBeDisabled();
    await userEvent.click(saturday, { pointerEventsCheck: 0 });
    await expect(
      canvas.getByRole("button", { name: /September 15th, 2026, selected/ }),
    ).toBeVisible();

    await expect(status).toHaveTextContent("Delivery on September 15, 2026");

    await userEvent.click(canvas.getByRole("button", { name: "Go to the Next Month" }));
    await waitFor(() => expect(canvas.getByRole("grid", { name: "October 2026" })).toBeVisible());
    await expect(canvas.queryByRole("grid", { name: "September 2026" })).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: /October 6th, 2026/ }));
    await expect(status).toHaveTextContent("Delivery on October 6, 2026");
  },
};

export const KeyboardNavigation: Story = {
  args: { disableWeekends: false },
  play: async ({ canvas }) => {
    const status = canvas.getByRole("status", { name: "Selected date" });
    await userEvent.click(canvas.getByRole("button", { name: /September 15th, 2026/ }));
    await expect(status).toHaveTextContent("Delivery on September 15, 2026");

    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: /September 16th, 2026/ })).toHaveFocus(),
    );

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: /September 23rd, 2026/ })).toHaveFocus(),
    );

    await userEvent.keyboard("{Enter}");
    await expect(status).toHaveTextContent("Delivery on September 23, 2026");

    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(canvas.getByRole("grid", { name: "October 2026" })).toBeVisible());
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: /October 23rd, 2026/ })).toHaveFocus(),
    );
  },
};

export const WeekNumbers: Story = {
  args: { showWeekNumber: true, showOutsideDays: false, disableWeekends: false },
};

export const Range: Story = {
  render: () => <TripDates />,
  play: async ({ canvas }) => {
    const status = canvas.getByRole("status", { name: "Selected range" });
    await expect(status).toHaveTextContent("From September 14, 2026 to September 18, 2026");

    const october = within(canvas.getByRole("grid", { name: "October 2026" }));
    await userEvent.click(october.getByRole("button", { name: /October 2nd, 2026/ }));
    await expect(status).toHaveTextContent("From September 14, 2026 to October 2, 2026");
  },
};

export const MonthAndYearDropdowns: Story = {
  render: () => (
    <div className="w-fit rounded-control border">
      <Calendar
        mode="single"
        today={today}
        defaultMonth={september}
        captionLayout="dropdown"
        startMonth={new Date(2024, 0, 1)}
        endMonth={new Date(2028, 11, 1)}
      />
    </div>
  ),
};
