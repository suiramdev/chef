import { expect, test } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";

test("page tabs reorder by drag and by keyboard without switching pages", async () => {
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
    const tab = (name: string) => tabs.getByRole("tab", { name, exact: true });
    const order = () => tabs.getByRole("tab").allInnerTexts();

    for (const name of ["Change requests & issues", "Drafts", "Analytics"])
      await window.getByRole("link", { name, exact: true }).click();

    await expect(tabs.getByRole("tab")).toHaveCount(4);

    const initial = await order();

    expect(initial.slice(1)).toEqual(["Change requests & issues", "Drafts", "Analytics"]);
    await expect(tab("Analytics")).toHaveAttribute("aria-selected", "true");

    await tab("Change requests & issues").dragTo(tab("Analytics"), {
      targetPosition: { x: 60, y: 10 },
    });

    await expect
      .poll(order)
      .toEqual([initial[0], "Drafts", "Analytics", "Change requests & issues"]);

    await expect(tab("Analytics")).toHaveAttribute("aria-selected", "true");
    await expect(window).toHaveURL(/#\/analytics/);

    await tab("Analytics").focus();
    await tab("Analytics").press("Alt+Shift+ArrowLeft");

    await expect
      .poll(order)
      .toEqual([initial[0], "Analytics", "Drafts", "Change requests & issues"]);

    await expect(tab("Analytics")).toBeFocused();
    await expect(window.getByRole("status", { name: "Page tab movement" })).toHaveText(
      "Analytics moved to position 2 of 4.",
    );

    await tab("Analytics").press("ArrowRight");

    await expect(tab("Drafts")).toHaveAttribute("aria-selected", "true");
    await expect
      .poll(order)
      .toEqual([initial[0], "Analytics", "Drafts", "Change requests & issues"]);
  });
});
