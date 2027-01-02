import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@chef/ui/components/table";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";

const NUMBERS = ["INV001", "INV002", "INV003", "INV004", "INV005"];

function InvoiceRow({
  number,
  status,
  method,
  children,
}: {
  number: string;
  status: string;
  method: string;
  children: string;
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="weight-semibold">{number}</span>
      </TableCell>
      <TableCell>{status}</TableCell>
      <TableCell>{method}</TableCell>
      <TableCell className="text-right">{children}</TableCell>
    </TableRow>
  );
}

function Invoices() {
  return (
    <Table className="min-w-lg">
      <TableCaption>Recent invoices</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Invoice</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Method</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <InvoiceRow number="INV001" status="Paid" method="Credit card">
          $250.00
        </InvoiceRow>
        <InvoiceRow number="INV002" status="Pending" method="PayPal">
          $150.00
        </InvoiceRow>
        <InvoiceRow number="INV003" status="Unpaid" method="Bank transfer">
          $350.00
        </InvoiceRow>
        <InvoiceRow number="INV004" status="Paid" method="Credit card">
          $450.00
        </InvoiceRow>
        <InvoiceRow number="INV005" status="Paid" method="PayPal">
          $550.00
        </InvoiceRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={3}>Total</TableCell>
          <TableCell className="text-right">$1,750.00</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

function SelectableRow({
  number,
  status,
  selected,
  onSelectedChange,
  children,
}: {
  number: string;
  status: string;
  selected: boolean;
  onSelectedChange: (selected: boolean) => void;
  children: string;
}) {
  return (
    <TableRow data-state={selected ? "selected" : undefined}>
      <TableCell>
        <Checkbox
          aria-label={`Select ${number}`}
          checked={selected}
          onCheckedChange={onSelectedChange}
        />
      </TableCell>
      <TableCell>
        <span className="weight-semibold">{number}</span>
      </TableCell>
      <TableCell>{status}</TableCell>
      <TableCell className="text-right">{children}</TableCell>
    </TableRow>
  );
}

function SelectableInvoices() {
  const [selected, setSelected] = useState<string[]>([]);
  const allSelected = selected.length === NUMBERS.length;

  function toggle(number: string, checked: boolean) {
    setSelected((current) =>
      NUMBERS.filter((entry) => (entry === number ? checked : current.includes(entry))),
    );
  }

  return (
    <div className="flex min-w-lg flex-col gap-3">
      <Table>
        <TableCaption>Select invoices to export</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <Checkbox
                aria-label="Select all invoices"
                checked={allSelected}
                indeterminate={selected.length > 0 && !allSelected}
                onCheckedChange={(checked) => setSelected(checked ? NUMBERS : [])}
              />
            </TableHead>
            <TableHead>Invoice</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <SelectableRow
            number="INV001"
            status="Paid"
            selected={selected.includes("INV001")}
            onSelectedChange={(checked) => toggle("INV001", checked)}
          >
            $250.00
          </SelectableRow>
          <SelectableRow
            number="INV002"
            status="Pending"
            selected={selected.includes("INV002")}
            onSelectedChange={(checked) => toggle("INV002", checked)}
          >
            $150.00
          </SelectableRow>
          <SelectableRow
            number="INV003"
            status="Unpaid"
            selected={selected.includes("INV003")}
            onSelectedChange={(checked) => toggle("INV003", checked)}
          >
            $350.00
          </SelectableRow>
          <SelectableRow
            number="INV004"
            status="Paid"
            selected={selected.includes("INV004")}
            onSelectedChange={(checked) => toggle("INV004", checked)}
          >
            $450.00
          </SelectableRow>
          <SelectableRow
            number="INV005"
            status="Paid"
            selected={selected.includes("INV005")}
            onSelectedChange={(checked) => toggle("INV005", checked)}
          >
            $550.00
          </SelectableRow>
        </TableBody>
      </Table>
      <p role="status" className="text-body text-muted-foreground">
        {selected.length} of {NUMBERS.length} selected: {selected.join(", ") || "none"}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Table",
  component: Table,
  render: () => <Invoices />,
} satisfies Meta<typeof Table>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InvoiceList: Story = {};

export const RowSelection: Story = {
  render: () => <SelectableInvoices />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("table", { name: "Select invoices to export" })).toBeVisible();
    const status = canvas.getByRole("status");
    const selectAll = canvas.getByRole("checkbox", { name: "Select all invoices" });
    await expect(status).toHaveTextContent("0 of 5 selected: none");

    await userEvent.click(canvas.getByRole("checkbox", { name: "Select INV003" }));
    await userEvent.click(canvas.getByRole("checkbox", { name: "Select INV005" }));
    await expect(canvas.getByRole("checkbox", { name: "Select INV003" })).toBeChecked();
    await expect(selectAll).toHaveAttribute("aria-checked", "mixed");
    await expect(status).toHaveTextContent("2 of 5 selected: INV003, INV005");

    await userEvent.click(selectAll);
    await expect(selectAll).toBeChecked();
    await expect(status).toHaveTextContent(
      "5 of 5 selected: INV001, INV002, INV003, INV004, INV005",
    );

    await userEvent.keyboard(" ");
    await expect(selectAll).not.toBeChecked();
    await expect(canvas.getByRole("checkbox", { name: "Select INV003" })).not.toBeChecked();
    await expect(status).toHaveTextContent("0 of 5 selected: none");
  },
};
