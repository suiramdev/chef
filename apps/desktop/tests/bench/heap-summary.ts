import { readFile } from "node:fs/promises";

import { Schema } from "effect";

const NumberFields = Schema.declare(
  (input): input is readonly number[] =>
    Array.isArray(input) && (input.length === 0 || Number.isFinite(input[0])),
  { expected: "a numeric heap snapshot array" },
);

const StringTable = Schema.declare(
  (input): input is readonly string[] =>
    Array.isArray(input) && (input.length === 0 || Schema.is(Schema.String)(input[0])),
  { expected: "a heap snapshot string table" },
);

const HeapSnapshot = Schema.Struct({
  snapshot: Schema.Struct({
    meta: Schema.Struct({
      node_fields: Schema.Array(Schema.String),
      node_types: Schema.Array(Schema.Unknown),
      edge_fields: Schema.Array(Schema.String),
      edge_types: Schema.Array(Schema.Unknown),
    }),
    node_count: Schema.Number,
  }),
  nodes: NumberFields,
  edges: NumberFields,
  strings: StringTable,
});

type HeapSnapshot = typeof HeapSnapshot.Type;

const decodeHeapSnapshot = Schema.decodeUnknownSync(Schema.fromJsonString(HeapSnapshot));

type Group = { count: number; self: number };

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

export function summarize(heap: HeapSnapshot, top = 25): string {
  const { meta } = heap.snapshot;
  const nodeFields = meta.node_fields.length;
  const edgeFields = meta.edge_fields.length;
  const nodeTypes = Schema.decodeUnknownSync(Schema.Array(Schema.String))(meta.node_types[0]);
  const edgeTypes = Schema.decodeUnknownSync(Schema.Array(Schema.String))(meta.edge_types[0]);
  const typeOffset = meta.node_fields.indexOf("type");
  const nameOffset = meta.node_fields.indexOf("name");
  const selfOffset = meta.node_fields.indexOf("self_size");
  const edgeCountOffset = meta.node_fields.indexOf("edge_count");
  const detachedOffset = meta.node_fields.indexOf("detachedness");
  const edgeTypeOffset = meta.edge_fields.indexOf("type");
  const edgeNameOffset = meta.edge_fields.indexOf("name_or_index");
  const edgeToOffset = meta.edge_fields.indexOf("to_node");
  const elementEdge = edgeTypes.indexOf("element");
  const hiddenEdge = edgeTypes.indexOf("hidden");
  const objectType = nodeTypes.indexOf("object");
  const nativeType = nodeTypes.indexOf("native");
  const count = heap.nodes.length / nodeFields;
  const nodes = Float64Array.from(heap.nodes);
  const edges = Float64Array.from(heap.edges);
  const strings = heap.strings.map(String);
  const firstEdge = new Uint32Array(count + 1);

  for (let node = 0; node < count; node++)
    firstEdge[node + 1] =
      firstEdge[node]! + nodes[node * nodeFields + edgeCountOffset]! * edgeFields;

  const typeOf = (node: number) => nodes[node * nodeFields + typeOffset]!;
  const selfOf = (node: number) => nodes[node * nodeFields + selfOffset]!;
  const nameOf = (node: number) => strings[nodes[node * nodeFields + nameOffset]!] ?? "";
  const target = (edge: number) => edges[edge + edgeToOffset]! / nodeFields;
  const edgeName = (edge: number) => {
    const type = edges[edge + edgeTypeOffset];
    const name = edges[edge + edgeNameOffset]!;

    return type === elementEdge || type === hiddenEdge ? `[${name}]` : (strings[name] ?? "");
  };

  const shape = (node: number) => {
    const names: string[] = [];

    for (
      let edge = firstEdge[node]!;
      edge < firstEdge[node + 1]! && names.length < 6;
      edge += edgeFields
    )
      if (edges[edge + edgeTypeOffset] === edgeTypes.indexOf("property"))
        names.push(edgeName(edge));

    return names.join(",");
  };

  const label = (node: number) => {
    const type = nodeTypes[typeOf(node)] ?? "?";
    const name = nameOf(node);

    if (typeOf(node) === objectType && name === "Object") return `Object{${shape(node)}}`;
    if (typeOf(node) === objectType || typeOf(node) === nativeType) return name.slice(0, 80);

    return `(${type})${type === "closure" ? ` ${name.slice(0, 60)}` : ""}`;
  };

  const propertyType = edgeTypes.indexOf("property");
  const properties = (node: number) => {
    const names = new Set<string>();

    for (let edge = firstEdge[node]!; edge < firstEdge[node + 1]!; edge += edgeFields)
      if (edges[edge + edgeTypeOffset] === propertyType) names.add(edgeName(edge));

    return names;
  };

  const owned = new Map<number, string>();
  const claim = (node: number, category: string, edge: string) => {
    for (let slot = firstEdge[node]!; slot < firstEdge[node + 1]!; slot += edgeFields)
      if (edges[slot + edgeTypeOffset] === propertyType && edgeName(slot) === edge)
        owned.set(target(slot), category);
  };

  const threadEvents = "Thread events kept by useThread (committed + events state)";
  const projections = "Thread projection entries (projectThread)";
  const markdown = "Markdown syntax trees kept by react-markdown";
  const react = "React fibers, hooks, effects and elements";
  const terminal = "xterm.js buffers";
  const dom = "DOM and Blink native objects";
  const engine = "Code, closures and engine internals";
  const text = "Other strings";
  const other = "Other JS objects";
  const categoryOf = Array.from<string>({ length: count });

  for (let node = 0; node < count; node++) {
    const type = nodeTypes[typeOf(node)] ?? "";
    const name = nameOf(node);

    if (
      name.startsWith("system / ExternalStringData") ||
      name.startsWith("system / ExternalOneByteString")
    )
      categoryOf[node] = "Script sources and external strings";
    else if (typeOf(node) === objectType && name === "Object") {
      const names = properties(node);

      if (names.has("sequence") && names.has("runId") && names.has("type")) {
        categoryOf[node] = threadEvents;
        claim(node, threadEvents, "text");
      } else if (
        names.has("kind") &&
        names.has("runId") &&
        (names.has("turn") || names.has("mission"))
      ) {
        categoryOf[node] = projections;
        claim(node, projections, "text");
      } else if (
        (names.has("position") && names.has("type")) ||
        (names.has("line") && names.has("column") && names.has("offset")) ||
        (names.has("start") && names.has("end") && names.size === 2)
      )
        categoryOf[node] = markdown;
      else if (
        names.has("memoizedState") ||
        (names.has("create") && names.has("deps")) ||
        (names.has("$$typeof") && names.has("props")) ||
        (names.has("destroy") && names.size <= 2) ||
        (names.has("current") && names.size <= 2)
      )
        categoryOf[node] = react;
      else categoryOf[node] = other;
    } else if (name === "FiberNode" || name === "FiberRootNode") categoryOf[node] = react;
    else if (/^(BufferLine|CircularList|Buffer|BufferSet|CellData|AttributeData)$/.test(name))
      categoryOf[node] = terminal;
    else if (
      type === "native" ||
      /^(HTML|SVG|Text$|Comment$|CSS|DOM|Detached |blink::|Range$|ResizeObserver|MutationObserver)/.test(
        name,
      )
    )
      categoryOf[node] = dom;
    else if (type === "string" || type === "concatenated string" || type === "sliced string")
      categoryOf[node] = text;
    else if (
      [
        "code",
        "closure",
        "hidden",
        "object shape",
        "synthetic",
        "number",
        "regexp",
        "bigint",
        "symbol",
      ].includes(type) ||
      name.startsWith("system /")
    )
      categoryOf[node] = engine;
    else categoryOf[node] = other;
  }

  for (const [node, category] of owned) if (categoryOf[node] === text) categoryOf[node] = category;

  const groups = new Map<string, Group>();
  const categories = new Map<string, Group>();
  let detached = 0;
  let total = 0;

  for (let node = 0; node < count; node++) {
    const key = label(node);
    const group = groups.get(key) ?? { count: 0, self: 0 };
    const category = categories.get(categoryOf[node]!) ?? { count: 0, self: 0 };

    group.count++;
    group.self += selfOf(node);
    category.count++;
    category.self += selfOf(node);
    total += selfOf(node);
    groups.set(key, group);
    categories.set(categoryOf[node]!, category);

    if (detachedOffset >= 0 && nodes[node * nodeFields + detachedOffset] === 2) detached++;
  }

  const lines = [
    `Total self size ${megabytes(total)}, ${count} nodes, ${detached} detached native nodes.`,
    "",
    "| Category | Objects | Self size |",
    "| --- | ---: | ---: |",
    ...[...categories]
      .sort((left, right) => right[1].self - left[1].self)
      .map(([key, group]) => `| ${key} | ${group.count} | ${megabytes(group.self)} |`),
    "",
    "Largest groups by self size:",
    "",
    "| Group | Count | Self |",
    "| --- | ---: | ---: |",
    ...[...groups]
      .sort((left, right) => right[1].self - left[1].self)
      .slice(0, top)
      .map(
        ([key, group]) =>
          `| \`${key.replaceAll("|", "/")}\` | ${group.count} | ${megabytes(group.self)} |`,
      ),
  ];

  return lines.join("\n");
}

if (import.meta.main) {
  for (const file of process.argv.slice(2)) {
    process.stdout.write(`## ${file}\n\n`);
    process.stdout.write(`${summarize(decodeHeapSnapshot(await readFile(file, "utf8")))}\n\n`);
  }
}
