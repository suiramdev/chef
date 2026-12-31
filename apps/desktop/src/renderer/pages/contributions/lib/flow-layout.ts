export type FlowNode = { id: string; label: string; detail: string | null };

export type FlowEdge = { from: string; to: string; label: string | null };

export type Box = { x: number; y: number; width: number; height: number };

export type FlowLayout = {
  width: number;
  height: number;
  boxes: ReadonlyMap<string, Box>;
  edges: ReadonlyArray<{ edge: FlowEdge; path: string; label: Box | null }>;
};

export type FlowDirection = "across" | "down";

type Slot = { node: FlowNode | null; edge: FlowEdge | null; at: Box };

const boxWidth = { across: 172, down: 220 };
const between = 16;
const lane = 26;
const labelLine = 16;

const linesOf = (text: string, width: number, character: number) =>
  Math.ceil((text.length * character * 1.1) / width);

export function boxHeight({ label, detail }: Omit<FlowNode, "id">, width: number): number {
  const inner = width - 26;

  return 22 + linesOf(label, inner, 7) * 20 + (detail ? linesOf(detail, inner, 6.2) * 16 : 0);
}

function backEdges(
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
): ReadonlySet<FlowEdge> {
  const found = new Set<FlowEdge>();
  const open = new Set<string>();
  const done = new Set<string>();

  function visit(id: string) {
    open.add(id);

    for (const edge of edges) {
      if (edge.from !== id) continue;

      if (open.has(edge.to)) found.add(edge);
      else if (!done.has(edge.to)) visit(edge.to);
    }

    open.delete(id);
    done.add(id);
  }

  for (const { id } of nodes) if (!done.has(id)) visit(id);

  return found;
}

function ranksOf(
  nodes: ReadonlyArray<FlowNode>,
  forward: ReadonlyArray<FlowEdge>,
): ReadonlyMap<string, number> {
  const ranks = new Map(nodes.map(({ id }) => [id, 0]));

  for (const _ of nodes)
    for (const { from, to } of forward)
      ranks.set(to, Math.max(ranks.get(to) ?? 0, (ranks.get(from) ?? 0) + 1));

  return ranks;
}

export function flowLayout(
  nodes: ReadonlyArray<FlowNode>,
  edges: ReadonlyArray<FlowEdge>,
  direction: FlowDirection,
): FlowLayout {
  const across = direction === "across";
  const back = backEdges(nodes, edges);
  const forward = edges.filter((edge) => !back.has(edge));
  const ranks = ranksOf(nodes, forward);
  const rank = (id: string) => ranks.get(id) ?? 0;
  const layers: Slot[][] = Array.from({ length: Math.max(...ranks.values()) + 1 }, () => []);
  const width = boxWidth[direction];

  for (const node of nodes)
    layers[rank(node.id)]?.push({
      node,
      edge: null,
      at: { x: 0, y: 0, width, height: boxHeight(node, width) },
    });

  for (const edge of forward)
    for (let index = rank(edge.from) + 1; index < rank(edge.to); index += 1)
      layers[index]?.push({ node: null, edge, at: { x: 0, y: 0, width: 1, height: 1 } });

  const before = (slot: Slot, previous: ReadonlyArray<Slot>) => {
    const sources = previous.flatMap((other, index) =>
      forward.some(
        (edge) =>
          (slot.edge ? slot.edge === edge : slot.node?.id === edge.to) &&
          (other.edge ? other.edge === edge : other.node?.id === edge.from),
      )
        ? [index]
        : [],
    );

    return sources.length
      ? sources.reduce((total, index) => total + index, 0) / sources.length
      : previous.length;
  };

  for (const [index, layer] of layers.entries()) {
    const previous = layers[index - 1];

    if (!previous) continue;
    const weights = new Map(layer.map((slot) => [slot, before(slot, previous)]));

    layer.sort((left, right) => (weights.get(left) ?? 0) - (weights.get(right) ?? 0));
  }

  const incoming = (id: string) => forward.filter(({ to }) => to === id).length;
  const labelLayer = (edge: FlowEdge) =>
    incoming(edge.to) > 1 ? rank(edge.from) : rank(edge.to) - 1;

  const gaps = layers.map((_, index) => {
    const labels = forward.flatMap((edge) =>
      edge.label && labelLayer(edge) === index ? [edge.label.length] : [],
    );

    if (labels.length === 0) return 44;

    return across ? Math.min(132, Math.max(64, Math.max(...labels) * 6.5 + 34)) : 68;
  });

  const breadth = (slot: Slot) => (across ? slot.at.height : slot.at.width);
  const depth = (slot: Slot) => (across ? slot.at.width : slot.at.height);
  const spans = layers.map(
    (layer) =>
      layer.reduce((total, slot) => total + breadth(slot), 0) + between * (layer.length - 1),
  );

  const span = Math.max(...spans);
  const starts: number[] = [];
  const ends: number[] = [];
  let main = 0;

  for (const [index, layer] of layers.entries()) {
    const deep = Math.max(...layer.map(depth));
    let cross = (span - (spans[index] ?? 0)) / 2;

    starts.push(main);
    ends.push(main + deep);

    for (const slot of layer) {
      const size = breadth(slot);

      if (slot.edge) slot.at = across ? { ...slot.at, width: deep } : { ...slot.at, height: deep };
      const offset = main + (deep - depth(slot)) / 2;

      slot.at = { ...slot.at, x: across ? offset : cross, y: across ? cross : offset };
      cross += size + between;
    }

    main += deep + (index < layers.length - 1 ? (gaps[index] ?? 0) : 0);
  }

  const boxes = new Map(
    layers.flat().flatMap(({ node, at }) => (node ? [[node.id, at] as const] : [])),
  );

  const middle = (box: Box) => (across ? box.y + box.height / 2 : box.x + box.width / 2);
  const point = (along: number, cross: number) =>
    across ? `${along} ${cross}` : `${cross} ${along}`;

  const labelWidth = ({ label }: FlowEdge) => (label ? Math.min(150, label.length * 6.5 + 12) : 0);

  const lanes = new Map<FlowEdge, number>();
  let lanesEnd = span;

  for (const edge of back) {
    const room = across ? lane : Math.max(lane, labelWidth(edge) / 2 + 8);

    lanes.set(edge, lanesEnd + room);
    lanesEnd += across ? lane : room + labelWidth(edge) / 2;
  }

  const routes = edges.map((edge) => {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);

    if (!from || !to) return { edge, path: "", label: null };

    if (back.has(edge)) {
      const at = lanes.get(edge) ?? span;
      const same = edge.from === edge.to ? 24 : 0;
      const start = across ? from.x + from.width / 2 + same : from.y + from.height / 2 + same;
      const end = across ? to.x + to.width / 2 - same : to.y + to.height / 2 - same;
      const leave = across ? from.y + from.height : from.x + from.width;
      const arrive = across ? to.y + to.height : to.x + to.width;
      const size = labelWidth(edge);
      const centre = (start + end) / 2;

      return {
        edge,
        path: `M ${point(start, leave)} L ${point(start, at)} L ${point(end, at)} L ${point(end, arrive)}`,
        label: edge.label
          ? {
              x: (across ? centre : at) - size / 2,
              y: (across ? at : centre) - labelLine / 2,
              width: size,
              height: labelLine,
            }
          : null,
      };
    }

    const stops = [
      from,
      ...layers.flatMap((layer) => layer.flatMap((slot) => (slot.edge === edge ? [slot.at] : []))),
      to,
    ];

    const first = rank(edge.from);
    let path = `M ${point(across ? from.x + from.width : from.y + from.height, middle(from))}`;
    let label: Box | null = null;

    for (const [offset, next] of stops.slice(1).entries()) {
      const previous = stops[offset];

      if (!previous) continue;
      const index = first + offset;
      const leave = ends[index] ?? 0;
      const arrive = starts[index + 1] ?? 0;
      const reach = next === to ? (across ? to.x : to.y) - 2 : arrive;
      const source = middle(previous);
      const target = middle(next);
      const labelled = edge.label !== null && labelLayer(edge) === index;
      const early = incoming(edge.to) <= 1;
      const turn = labelled ? (early ? leave + 12 : arrive - 14) : (leave + arrive) / 2;

      path += ` L ${point(turn, source)} L ${point(turn, target)} L ${point(reach, target)}`;

      if (!labelled) continue;
      const cross = early ? target : source;
      const start = early ? turn : leave;
      const end = early ? arrive - 8 : turn;

      label = across
        ? { x: start, y: cross - labelLine * 2 - 3, width: end - start, height: labelLine * 2 }
        : {
            x: cross - 80,
            y: (leave + arrive) / 2 - labelLine - 2,
            width: 160,
            height: labelLine * 2,
          };
    }

    return { edge, path, label };
  });

  const reach = [...boxes.values(), ...routes.flatMap(({ label }) => label ?? [])];
  const top = Math.min(0, ...reach.map(({ y }) => y));
  const left = Math.min(0, ...reach.map(({ x }) => x));
  const crossEnd = lanes.size ? lanesEnd + 10 : span;
  const right = Math.max(across ? main : crossEnd, ...reach.map((box) => box.x + box.width));
  const bottom = Math.max(across ? crossEnd : main, ...reach.map((box) => box.y + box.height));
  const move = (box: Box): Box => ({ ...box, x: box.x - left, y: box.y - top });

  return {
    width: Math.ceil(right - left),
    height: Math.ceil(bottom - top),
    boxes: new Map([...boxes].map(([id, box]) => [id, move(box)])),
    edges: routes.map(({ edge, path, label }) => ({
      edge,
      path: path.replace(
        /([ML]) (\S+) (\S+)/g,
        (_, command: string, x: string, y: string) =>
          `${command} ${Number(x) - left} ${Number(y) - top}`,
      ),
      label: label && move(label),
    })),
  };
}
