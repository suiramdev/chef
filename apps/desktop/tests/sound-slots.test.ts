/// <reference types="bun-types" />

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import {
  resolveSoundSlot,
  type SoundSlot,
  type SoundTrigger,
} from "../src/renderer/shared/lib/sound/slots";

beforeAll(() => GlobalRegistrator.register());

afterAll(() => GlobalRegistrator.unregister());

const pointer: SoundTrigger = { type: "pointer" };
const key = (name: string): SoundTrigger => ({ type: "key", key: name });

function render(html: string): Element {
  document.body.innerHTML = html;

  const target = document.querySelector("[data-target]");

  if (!target) throw new Error("Fixture needs a [data-target] element");

  return target;
}

describe("interaction types map to slots", () => {
  test.each<[string, string, SoundSlot]>([
    ["button", `<button data-target>Save</button>`, "tap"],
    ["icon inside a button", `<button><svg data-target></svg></button>`, "tap"],
    ["navigation link", `<a href="#/settings" data-target>Settings</a>`, "tap"],
    ["tab", `<div role="tab" data-target>Diff</div>`, "tap"],
    ["unpressed toggle", `<button aria-pressed="false" data-target>Dark</button>`, "toggle-on"],
    ["pressed toggle", `<button aria-pressed="true" data-target>Dark</button>`, "toggle-off"],
    ["switch off", `<button role="switch" aria-checked="false" data-target></button>`, "toggle-on"],
    ["switch on", `<span role="switch" data-checked data-target></span>`, "toggle-off"],
    ["checkbox", `<span role="checkbox" aria-checked="true" data-target></span>`, "toggle-off"],
    ["radio", `<button role="radio" aria-checked="false" data-target></button>`, "toggle-on"],
    ["select option", `<div role="option" data-target>Glass</div>`, "select"],
    ["menu item", `<div role="menuitem" data-target>Rename</div>`, "select"],
    ["closed popover trigger", `<button aria-expanded="false" data-target>More</button>`, "open"],
    ["open collapsible trigger", `<button aria-expanded="true" data-target>Hide</button>`, "close"],
    ["dialog trigger", `<button data-slot="dialog-trigger" data-target>Add</button>`, "open"],
    ["dialog close", `<button data-slot="dialog-close" data-target>Cancel</button>`, "close"],
    ["select trigger", `<div role="combobox" aria-expanded="false" data-target></div>`, "open"],
    ["submenu trigger", `<div role="menuitem" aria-haspopup="menu" data-target>Move</div>`, "open"],
    [
      "composer stop",
      `<button data-slot="composer-submit" data-mode="stop" data-target></button>`,
      "tap",
    ],
  ])("%s", (_, html, slot) => {
    expect(resolveSoundSlot(render(html), pointer)).toBe(slot);
  });
});

describe("silent targets", () => {
  test.each([
    ["plain text", `<p data-target>Hello</p>`],
    ["disabled button", `<button disabled data-target>Save</button>`],
    ["aria-disabled item", `<div role="option" aria-disabled="true" data-target>Gone</div>`],
    ["data-disabled item", `<div role="menuitem" data-disabled data-target>Gone</div>`],
    ["button in disabled fieldset", `<fieldset disabled><button data-target></button></fieldset>`],
    ["opt-out", `<button data-sound="off" data-target>Quiet</button>`],
    ["opt-out ancestor", `<div data-sound="off"><button><span data-target></span></button></div>`],
    ["text input", `<input type="text" data-target />`],
    ["textarea", `<textarea data-target></textarea>`],
    ["rich editor", `<div contenteditable="true"><p data-target>Hi</p></div>`],
    ["code copy", `<button data-streamdown="code-block-copy-button" data-target></button>`],
    ["composer send", `<button data-slot="composer-submit" data-mode="send" data-target></button>`],
  ])("%s", (_, html) => {
    expect(resolveSoundSlot(render(html), pointer)).toBeNull();
  });
});

test("an override slot wins over the role", () => {
  expect(
    resolveSoundSlot(render(`<button data-sound="success" data-target>Done</button>`), pointer),
  ).toBe("success");

  expect(
    resolveSoundSlot(render(`<div data-sound="tap"><span data-target>Card</span></div>`), pointer),
  ).toBe("tap");
});

test("an unknown override falls back to the role", () => {
  expect(
    resolveSoundSlot(render(`<button data-sound="boom" data-target>Go</button>`), pointer),
  ).toBe("tap");
});

describe("keyboard", () => {
  test("Enter and Space activate buttons", () => {
    const button = render(`<button data-target>Save</button>`);

    expect(resolveSoundSlot(button, key("Enter"))).toBe("tap");
    expect(resolveSoundSlot(button, key(" "))).toBe("tap");
  });

  test("other keys stay silent", () => {
    expect(resolveSoundSlot(render(`<button data-target>Save</button>`), key("a"))).toBeNull();
  });

  test("Space does not follow a link", () => {
    const link = render(`<a href="#/home" data-target>Home</a>`);

    expect(resolveSoundSlot(link, key(" "))).toBeNull();
    expect(resolveSoundSlot(link, key("Enter"))).toBe("tap");
  });

  test("typing in a field stays silent", () => {
    const field = render(`<input type="text" data-target />`);

    expect(resolveSoundSlot(field, key(" "))).toBeNull();
    expect(resolveSoundSlot(field, key("Enter"))).toBeNull();
  });

  test("Enter in an open combobox chooses the highlighted option", () => {
    const search = render(
      `<input role="combobox" aria-expanded="true" aria-activedescendant="model-2" data-target />`,
    );

    expect(resolveSoundSlot(search, key("Enter"))).toBe("select");
  });

  test("Escape closes an open layer and is silent otherwise", () => {
    expect(
      resolveSoundSlot(
        render(`<div role="dialog"><button data-target></button></div>`),
        key("Escape"),
      ),
    ).toBe("close");

    expect(resolveSoundSlot(render(`<button data-target></button>`), key("Escape"))).toBeNull();
  });
});
