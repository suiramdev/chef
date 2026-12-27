import { expect, test } from "bun:test";

import { holdTurn, takeTurn } from "../src/ui/sheet-turns";

test("a sheet opens only once every closing sheet is gone", () => {
  const opened: string[] = [];
  const menuGone = holdTurn();
  const detailsGone = holdTurn();

  takeTurn(() => opened.push("delete"));
  menuGone();

  expect(opened).toEqual([]);

  detailsGone();

  expect(opened).toEqual(["delete"]);

  takeTurn(() => opened.push("rename"));

  expect(opened).toEqual(["delete", "rename"]);
});

test("a sheet closed while it waits never opens", () => {
  const opened: string[] = [];
  const menuGone = holdTurn();
  const cancel = takeTurn(() => opened.push("delete"));

  cancel();
  menuGone();

  expect(opened).toEqual([]);
});
