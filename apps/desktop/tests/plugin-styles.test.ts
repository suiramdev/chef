/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { ownSelectors } from "../src/renderer/shared/plugins/styles";

const own = ':where([data-plugin="jar"])';

test("a plug-in's selectors only match the elements it made", () => {
  for (const [written, kept] of [
    ["button", `button${own}`],
    [".dark .shelf > .jar:hover", `.dark .shelf > .jar:hover${own}`],
    [".jar::before", `.jar${own}::before`],
    [".shelf ::selection", `.shelf *${own}::selection`],
    ["::placeholder", `*${own}::placeholder`],
    [":is(h1, h2), p", `:is(h1, h2)${own}, p${own}`],
    ['a[title="x, y::z"]', `a[title="x, y::z"]${own}`],
    [String.raw`.a\,b`, String.raw`.a\,b${own}`],
    ["&:hover", `&:hover${own}`],
  ] as const)
    expect(ownSelectors(written, "jar")).toBe(kept);
});
