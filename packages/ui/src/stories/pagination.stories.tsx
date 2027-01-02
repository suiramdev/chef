import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@chef/ui/components/pagination";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type MouseEvent } from "react";
import { expect, userEvent, within } from "storybook/test";

const PAGE_SIZE = 5;

function visiblePages(page: number, pageCount: number) {
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b);

  return pages.map((n, index) => ({ n, gapBefore: index > 0 && n - pages[index - 1]! > 1 }));
}

function ResultsPager({ pageCount = 10 }: { pageCount?: number }) {
  const [page, setPage] = useState(1);
  const first = (page - 1) * PAGE_SIZE + 1;
  const items = Array.from({ length: PAGE_SIZE }, (_, index) => `Result ${first + index}`);
  const pages = visiblePages(page, pageCount);
  const atStart = page === 1;
  const atEnd = page === pageCount;

  const goTo = (target: number) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();

    if (target >= 1 && target <= pageCount) setPage(target);
  };

  return (
    <div className="flex w-md flex-col gap-4">
      <ul aria-label="Results" className="flex flex-col gap-1 rounded-control border p-3 text-body">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p role="status" className="text-body text-muted-foreground">
        Page {page} of {pageCount}
      </p>
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              href={atStart ? undefined : `?page=${page - 1}`}
              aria-disabled={atStart || undefined}
              onClick={goTo(page - 1)}
            />
          </PaginationItem>
          {pages.flatMap(({ n, gapBefore }) => [
            gapBefore ? (
              <PaginationItem key={`gap-${n}`}>
                <PaginationEllipsis />
              </PaginationItem>
            ) : null,
            <PaginationItem key={n}>
              <PaginationLink href={`?page=${n}`} isActive={n === page} onClick={goTo(n)}>
                {n}
              </PaginationLink>
            </PaginationItem>,
          ])}
          <PaginationItem>
            <PaginationNext
              href={atEnd ? undefined : `?page=${page + 1}`}
              aria-disabled={atEnd || undefined}
              onClick={goTo(page + 1)}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}

const meta = {
  title: "Primitives/Pagination",
  component: Pagination,
  render: () => <ResultsPager />,
} satisfies Meta<typeof Pagination>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Results: Story = {
  play: async ({ canvas }) => {
    const status = canvas.getByRole("status");
    const results = canvas.getByRole("list", { name: "Results" });
    const nav = within(canvas.getByRole("navigation", { name: "pagination" }));
    const previous = nav.getByRole("button", { name: "Go to previous page" });
    const next = nav.getByRole("button", { name: "Go to next page" });

    await expect(status).toHaveTextContent("Page 1 of 10");
    await expect(nav.getByRole("button", { name: "1" })).toHaveAttribute("aria-current", "page");
    await expect(previous).toHaveAttribute("aria-disabled", "true");
    await expect(previous).not.toHaveAttribute("href");

    await userEvent.click(previous);
    await expect(status).toHaveTextContent("Page 1 of 10");
    await expect(within(results).getByText("Result 1")).toBeVisible();

    await userEvent.click(next);
    await expect(status).toHaveTextContent("Page 2 of 10");
    await expect(within(results).getByText("Result 6")).toBeVisible();
    await expect(within(results).queryByText("Result 1")).not.toBeInTheDocument();
    await expect(nav.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("button", { name: "1" })).not.toHaveAttribute("aria-current");
    await expect(previous).not.toHaveAttribute("aria-disabled");

    await userEvent.click(nav.getByRole("button", { name: "10" }));
    await expect(status).toHaveTextContent("Page 10 of 10");
    await expect(within(results).getByText("Result 50")).toBeVisible();
    await expect(nav.getByRole("button", { name: "10" })).toHaveAttribute("aria-current", "page");
    await expect(next).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(previous);
    await expect(status).toHaveTextContent("Page 9 of 10");
    await expect(nav.getByRole("button", { name: "9" })).toHaveAttribute("aria-current", "page");
  },
};

export const FewPages: Story = { render: () => <ResultsPager pageCount={3} /> };
