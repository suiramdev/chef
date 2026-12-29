const ADVICE =
  "A story renders a component from plain props. When a component can't render without this, split it: a container that reads the data, and a view that takes strings, numbers, callbacks and children. See docs/storybook.md.";

const MOCKING_PACKAGES =
  /^(msw|msw-storybook-addon|nock|sinon|fetch-mock|axios-mock-adapter|mockdate|jest|jest-mock|vitest|bun:test|@faker-js\/faker|@anatine\/zod-mock|storybook-addon-module-mock)(\/|$)/;

const CHEF_DATA = /^@chef\/(domain|protocol|database)(\/|$)|(^|\/)shared\/api(\/|$)/;

const MOCK_WORD = /(^|[^a-z])(mock|fake|stub|dummy|fixture|faker)(s|ed)?($|[^a-z])/;

const MOCKING_OBJECTS = new Set(["vi", "vitest", "jest", "sb", "mock", "sinon", "nock", "msw"]);

const MOCKING_IMPORTS = new Set(["spyOn", "mocked", "mockReset", "sb"]);

const STATE_WRITES = new Set(["setState", "setQueryData", "setQueriesData"]);

const HOSTS = new Set(["window", "globalThis", "self", "global", "navigator"]);

const RECORD_KEY = /^id$|[a-z0-9](Id|Ids|At)$/;

const PROP_HOLDERS = new Set(["args", "argTypes", "parameters", "globals", "initialGlobals"]);

const words = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

const isMockName = (name) => MOCK_WORD.test(words(name));

const keyName = (property) => {
  if (property.type !== "Property" || property.computed) return undefined;

  return property.key.type === "Identifier" ? property.key.name : String(property.key.value);
};

const calleeName = (node) =>
  node.type === "MemberExpression" && !node.computed ? node.property.name : node.name;

const unwrapped = (node) => {
  let parent = node.parent;

  while (parent && /^TS(As|Satisfies|NonNull)Expression$/.test(parent.type)) parent = parent.parent;

  return parent;
};

const rootName = (node) => {
  let current = node;

  while (current.type === "MemberExpression" || /^TS\w+Expression$/.test(current.type))
    current = current.type === "MemberExpression" ? current.object : current.expression;

  return current.type === "Identifier" ? current.name : undefined;
};

const holdsProps = (node) => {
  const parent = unwrapped(node);

  return parent?.type === "Property" && PROP_HOLDERS.has(keyName(parent));
};

const isFunction = (node) => /^(ArrowFunction|Function)Expression$/.test(node?.type);

const isStyle = (array) => {
  const parent = unwrapped(array);
  const holder = parent?.type === "JSXExpressionContainer" ? parent.parent : parent;

  return (
    (holder?.type === "JSXAttribute" && /^style$|Style$/.test(holder.name.name)) ||
    (holder?.type === "Property" && /^style$|Style$/.test(keyName(holder) ?? ""))
  );
};

const isExpectation = (node) => {
  for (let current = node; current; current = current.parent) {
    if (current.type !== "CallExpression") continue;

    let callee = current.callee;

    while (callee.type === "MemberExpression") callee = callee.object;

    if (callee.type === "CallExpression" && calleeName(callee.callee) === "expect") return true;
  }

  return false;
};

const noMocks = {
  create(context) {
    const report = (node, messageId, data) => context.report({ node, messageId, data });

    const checkSource = (node) => {
      const source = node.source?.value;

      if (!source) return;

      if (MOCKING_PACKAGES.test(source)) report(node, "package", { source });
      else if (CHEF_DATA.test(source)) report(node, "chefData", { source });
      else if (isMockName(source)) report(node, "mockName", { name: source });
    };

    const checkName = (node) => {
      if (node?.type === "Identifier" && isMockName(node.name))
        report(node, "mockName", { name: node.name });
    };

    return {
      ImportDeclaration(node) {
        checkSource(node);

        for (const specifier of node.specifiers) {
          const imported = specifier.imported?.name ?? specifier.local.name;

          if (MOCKING_IMPORTS.has(imported) && /^storybook\/test$/.test(node.source.value))
            report(specifier, "mockCall", { name: imported });
          else checkName(specifier.local);
        }
      },
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ImportExpression: checkSource,
      VariableDeclarator(node) {
        checkName(node.id);
      },
      FunctionDeclaration(node) {
        checkName(node.id);
      },
      TSTypeAliasDeclaration(node) {
        checkName(node.id);
      },
      TSInterfaceDeclaration(node) {
        checkName(node.id);
      },
      CallExpression(node) {
        const { callee } = node;
        const name = calleeName(callee);

        if (callee.type === "MemberExpression") {
          const object = rootName(callee);

          if (MOCKING_OBJECTS.has(object) || /^mock[A-Z]/.test(name ?? ""))
            report(node, "mockCall", { name: `${object ?? "…"}.${name}` });
          else if (STATE_WRITES.has(name)) report(node, "stateWrite", { name });
          else if (
            (object === "Object" || object === "Reflect") &&
            /^(defineProperty|defineProperties|assign|set)$/.test(name) &&
            HOSTS.has(rootName(node.arguments[0] ?? {}))
          )
            report(node, "hostWrite");
        } else if (name === "fn" && node.arguments.length > 0) {
          report(node, "mockCall", { name: "fn(…)" });
        }
      },
      AssignmentExpression(node) {
        if (node.left.type === "MemberExpression" && HOSTS.has(rootName(node.left)))
          report(node, "hostWrite");
      },
      ObjectExpression(node) {
        if (holdsProps(node) || isExpectation(node)) return;

        const parent = unwrapped(node);

        if (parent?.type === "ArrayExpression") {
          if (!isStyle(parent)) report(node, "records");

          return;
        }

        const key = node.properties
          .filter((property) => !isFunction(property.value))
          .map(keyName)
          .find((name) => name && RECORD_KEY.test(name));

        if (key !== undefined) report(node, "record", { key });
      },
    };
  },
  meta: {
    type: "problem",
    schema: [],
    messages: {
      package: `"{{source}}" mocks data or modules. ${ADVICE}`,
      chefData: `A story can't build Chef's own data from "{{source}}". ${ADVICE}`,
      mockName: `"{{name}}" is mock data. ${ADVICE}`,
      mockCall: `{{name}} mocks a function or a module. ${ADVICE} Use fn() with no arguments for a callback.`,
      stateWrite: `{{name}}() fills a store with mock data. ${ADVICE}`,
      hostWrite: `This replaces a part of the browser with a mock. ${ADVICE}`,
      record: `An object with "{{key}}" is a mock record. ${ADVICE}`,
      records: `A list of objects is mock data. ${ADVICE} Render each item as a child instead.`,
    },
  },
};

export default {
  meta: { name: "chef-stories" },
  rules: { "no-mocks": noMocks },
};
