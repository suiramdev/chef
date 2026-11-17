import type { ComponentRenderer } from "@openuidev/react-lang";
// SAFETY: the library and ThemeProvider come from the package root together; its genui-lib entry bundles a second theme context that this ThemeProvider would not reach.
import { openuiLibrary } from "@openuidev/react-ui";
import { Schema } from "effect";
import { createElement } from "react";

type OpenuiComponent = (typeof openuiLibrary.components)[string];

// SAFETY: OpenUI evaluates props from parsed OpenUI Lang: JSON values, element nodes, and undefined for an omitted optional argument.
type PropValue = string | number | boolean | null | undefined | readonly PropValue[] | PropFields;

interface PropFields {
  readonly [field: string]: PropValue;
}

const imageFields: ReadonlySet<string> = new Set(["src", "bgImageSrc"]);

const isText = Schema.is(Schema.String);

const isInlineImage = Schema.is(Schema.String.check(Schema.isPattern(/^data:image\//i)));

const isFields = (value: PropValue): value is PropFields =>
  value !== null && value !== undefined && Object.getPrototypeOf(value) === Object.prototype;

// SAFETY: a nested component is its own element node and passes through its own wrapper.
const isElementNode = (fields: PropFields) =>
  fields["type"] === "element" && isText(fields["typeName"]);

// SAFETY: never fetch remote images, as in Chef's Markdown; loading them can leak transcript access. Image fields keep only inline data: images, and Markdown images in text become links, which open only when the user clicks them.
function localValue(value: PropValue, markdown: boolean, field?: string): PropValue {
  if (isText(value)) {
    if (field !== undefined && imageFields.has(field)) return isInlineImage(value) ? value : "";

    return markdown && value.includes("![") ? value.replaceAll("![", "[") : value;
  }

  if (Array.isArray(value)) {
    const items = value.map((item) => localValue(item, markdown));

    return items.every((item, index) => item === value[index]) ? value : items;
  }

  return isFields(value) && !isElementNode(value) ? localFields(value, markdown) : value;
}

function localFields(fields: PropFields, markdown: boolean): PropFields {
  const entries = Object.entries(fields).map(
    ([field, value]) => [field, localValue(value, markdown, field)] as const,
  );

  return entries.every(([field, value]) => value === fields[field])
    ? fields
    : Object.fromEntries(entries);
}

// SAFETY: code is shown as written, never parsed as Markdown.
const verbatim: ReadonlySet<string> = new Set(["CodeBlock"]);

const pictures: ReadonlySet<string> = new Set(["Image", "ImageBlock"]);

// SAFETY: a picture whose only content was a remote image shows its description, as Chef's Markdown does, instead of an empty frame.
const blockedPicture = (props: PropFields) => {
  const source = props["src"];
  const alt = props["alt"];

  return isText(source) && source !== "" && !isInlineImage(source)
    ? createElement(
        "span",
        { className: "text-muted-foreground" },
        isText(alt) && alt.trim() ? `[Image: ${alt}]` : "[Image]",
      )
    : undefined;
};

function localImagesOnly(definition: OpenuiComponent): OpenuiComponent {
  const Component = definition.component;
  const markdown = !verbatim.has(definition.name);
  const picture = pictures.has(definition.name);
  const Guarded: ComponentRenderer<PropFields> = (render) =>
    (picture ? blockedPicture(render.props) : undefined) ??
    createElement(Component, { ...render, props: localFields(render.props, markdown) });

  Guarded.displayName = `Chef(${definition.name})`;

  return { ...definition, component: Guarded };
}

// SAFETY: OpenUI's own components, schemas and prompt names stay unchanged; only what each renders is filtered.
export const chefOpenuiLibrary = openuiLibrary.extend({
  components: { override: Object.values(openuiLibrary.components).map(localImagesOnly) },
});
