import { createHash } from "node:crypto";

import { parse } from "@babel/parser";
import MagicString from "magic-string";

const interactive =
  /^(?:a|button|form|input|select|summary|textarea)$|(?:Button|Link|Trigger|Item|Action|Cancel|Close|Submit)$/;

const interactiveAttributes = new Set(["href", "to"]);

const wrappers = new Set(["memo", "forwardRef"]);

const digest = (text) => createHash("sha256").update(text).digest("hex").slice(0, 6);

const unwrapped = (node) =>
  node &&
  ["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression"].includes(node.type)
    ? unwrapped(node.expression)
    : node;

const isFunction = (node) =>
  node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression";

const wrappedFunction = (node) => {
  if (node?.type !== "CallExpression") return undefined;
  const callee = node.callee.type === "MemberExpression" ? node.callee.property : node.callee;
  const [first] = node.arguments;

  return wrappers.has(callee.name) ? (wrappedFunction(first) ?? first) : undefined;
};

const labelText = (text) =>
  text
    .replace(/[@#~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

export function analyze(code, base, { jsx = true } = {}) {
  const seams = [];
  const gaps = [];
  const edits = [];
  const declarations = [];
  const taken = new Map();

  const ast = parse(code, { sourceType: "module", plugins: jsx ? ["typescript", "jsx"] : ["typescript"] });
  const source = (node) => code.slice(node.start, node.end);
  const place = (node) => `${node.loc.start.line}:${node.loc.start.column + 1}`;

  const signature = (fn) =>
    digest(
      `${fn.async ? "async " : ""}${fn.params.map((param) => source(param).replace(/\s+/g, " ")).join(", ")}`,
    );

  const declare = (seam, fn) => {
    const name = `$chef${declarations.length}`;

    declarations.push(
      `var ${name}=$chefSeam(${JSON.stringify(seam.address)}${fn ? `,${fn}` : ""});`,
    );

    return name;
  };

  const add = (kind, name, node, fingerprint) => {
    const seam = { kind, address: `${base}#${name}`, fingerprint, place: place(node) };

    seams.push(seam);

    return seam;
  };

  const enter = (body, name) => {
    const at = body.directives.at(-1)?.end ?? body.start + 1;

    edits.push([at, `if(${name}&&${name}.on&&!${name}.skip())return ${name}.on(this,arguments);`]);
  };

  const cover = (kind, name, node, seamed) => {
    if (node.generator) gaps.push({ place: place(node), reason: `${name} is a generator` });
    else seamed(add(kind, name, node, signature(node)));
  };

  const wrap = (name, node) =>
    cover("function", name, node, (seam) => {
      edits.push(
        [node.start, `$chefWrap(${JSON.stringify(seam.address)},(`],
        [node.end, "))"],
      );
    });

  const member = (owner, holder, node, end) => {
    if (node.computed || node.key.type === "PrivateName") return;
    const key = node.key.name ?? node.key.value;

    cover("function", `${owner}.${key}`, node, (seam) => {
      const name = declare(seam);

      enter(node.body, name);
      edits.push([end, `;${name}.fn=${holder}[${JSON.stringify(key)}];`]);
    });
  };

  const elementName = (opening) => source(opening.name);

  const literal = (attributes, names) => {
    for (const name of names) {
      const value = attributes.find((item) => item.name.name === name)?.value;

      if (value?.type === "StringLiteral" && value.value) return labelText(value.value);
    }

    return "";
  };

  const textIn = (node) =>
    node.type === "JSXText"
      ? node.value
      : node.type === "JSXElement" || node.type === "JSXFragment"
        ? node.children.map(textIn).join(" ")
        : "";

  const label = (node) => {
    const attributes = node.openingElement.attributes.filter(
      (item) => item.type === "JSXAttribute",
    );

    const handler = attributes.find((item) => item.name.name === "onClick")?.value?.expression;

    return (
      literal(attributes, ["aria-label"]) ||
      labelText(textIn(node)) ||
      literal(attributes, ["label", "title", "to", "href", "value", "name"]) ||
      (handler?.type === "Identifier" ? handler.name : "")
    );
  };

  const isInteractive = (opening) =>
    interactive.test(elementName(opening)) ||
    opening.attributes.some(
      (item) =>
        item.type === "JSXAttribute" &&
        (/^on[A-Z]/.test(item.name.name) || interactiveAttributes.has(item.name.name)),
    );

  const elements = (node, owner, parent) => {
    if (Array.isArray(node)) {
      for (const item of node) elements(item, owner, parent);

      return;
    }

    if (typeof node?.type !== "string") return;

    if (node.type === "JSXElement" && isInteractive(node.openingElement)) {
      const text = label(node);
      const name = `${owner}/${elementName(node.openingElement)}${text ? `[${text}]` : ""}`;
      const attributes = node.openingElement.attributes
        .map((item) => (item.type === "JSXAttribute" ? source(item.name) : "..."))
        .toSorted()
        .join(" ");

      const same = taken.get(name) ?? [];
      const seam = add(
        "element",
        same.length === 0 ? name : `${name}~${same.length + 1}`,
        node,
        attributes,
      );

      same.push(seam);
      taken.set(name, same);

      const braces = ["JSXElement", "JSXFragment", "JSXAttribute"].includes(parent.type);

      edits.push(
        [node.start, `${braces ? "{" : ""}$chefElement(${declare(seam)},`],
        [node.end, `)${braces ? "}" : ""}`],
      );
    }

    for (const [key, child] of Object.entries(node))
      if (key !== "loc" && !key.endsWith("Comments")) elements(child, owner, node);
  };

  for (const statement of ast.program.body) {
    const node =
      /^Export(?:Named|Default)Declaration$/.test(statement.type) && statement.declaration
        ? statement.declaration
        : statement;

    if (node.type === "FunctionDeclaration") {
      const name = node.id?.name ?? "default";

      if (node.id)
        cover("function", name, node, (seam) => enter(node.body, declare(seam, name)));
      else gaps.push({ place: place(node), reason: "the default export has no name" });

      elements([node.params, node.body], name, node);
    } else if (node.type === "ClassDeclaration" && node.id && !node.declare) {
      for (const item of node.body.body)
        if (item.type === "ClassMethod" && item.kind === "method" && !item.static)
          member(node.id.name, `${node.id.name}.prototype`, item, statement.end);

      elements(node.body, node.id.name, node);
    } else if (node.type === "VariableDeclaration" && !node.declare)
      for (const { id, init } of node.declarations) {
        if (!init || id.type !== "Identifier") continue;
        const value = unwrapped(init);
        const inner = unwrapped(wrappedFunction(value));

        if (isFunction(value)) wrap(id.name, value);
        else if (isFunction(inner)) wrap(id.name, inner);
        else if (value.type === "ObjectExpression")
          for (const item of value.properties)
            if (item.type === "ObjectMethod" && item.kind === "method")
              member(id.name, id.name, item, statement.end);
            else if (item.type === "ObjectProperty" && !item.computed && isFunction(item.value))
              wrap(`${id.name}.${item.key.name ?? item.key.value}`, item.value);

        elements(init, id.name, node);
      }
    else elements(node, "module", statement);
  }

  for (const same of taken.values())
    for (const [index, seam] of same.entries())
      seam.fingerprint = digest(
        same.length > 1 ? `${seam.fingerprint} ${index + 1}/${same.length}` : seam.fingerprint,
      );

  return { seams, gaps, edits, declarations };
}

export function rewrite(code, { edits, declarations }, runtime) {
  if (edits.length === 0) return undefined;
  const output = new MagicString(code);

  for (const [at, text] of edits.filter(([, text]) => /^(?:\)|;)/.test(text)).toReversed())
    output.appendLeft(at, text);

  for (const [at, text] of edits.filter(([, text]) => !/^(?:\)|;)/.test(text)))
    output.appendRight(at, text);

  output.prepend(
    `import{seam as $chefSeam,wrap as $chefWrap,element as $chefElement}from${JSON.stringify(runtime)};${declarations.join("")}`,
  );

  return { code: output.toString(), map: output.generateMap({ hires: "boundary" }) };
}
