import type { GuideDiagram as Diagram } from "@chef/domain";
import { useMemo } from "react";

import { flowLayout } from "../lib/flow-layout";
import { useWidth } from "../lib/use-width";
import {
  CanvasArrowView,
  CanvasBoxView,
  CanvasLifelineView,
  CanvasTextView,
  ComparisonView,
  DiagramBoxView,
  DiagramCanvasView,
  DiagramLinkView,
  DiagramMessageView,
  DiagramStepsView,
  DiagramStepView,
  DiagramView,
} from "./GuideDiagramView";

type Flow = Extract<Diagram, { type: "flow" }>;

type Sequence = Extract<Diagram, { type: "sequence" }>;

const actorHeight = 36;
const narrowestActor = 150;
const widestActor = 230;

function pathEnd(path: string) {
  const [before, end] = [...path.matchAll(/[ML] (\S+) (\S+)/g)]
    .slice(-2)
    .map(([, x, y]) => ({ x: Number(x), y: Number(y) }));

  if (!before || !end) return { tip: { x: 0, y: 0 }, heading: "right" as const };

  const heading =
    Math.abs(end.x - before.x) >= Math.abs(end.y - before.y)
      ? end.x >= before.x
        ? "right"
        : "left"
      : end.y >= before.y
        ? "down"
        : "up";

  return { tip: end, heading } as const;
}

function FlowDiagram({ diagram, width }: { diagram: Flow; width: number }) {
  const { nodes, edges } = diagram;
  const layouts = useMemo(
    () => [flowLayout(nodes, edges, "across"), flowLayout(nodes, edges, "down")],
    [nodes, edges],
  );

  const layout = layouts.find((option) => option.width <= width);
  const names = new Map(nodes.map(({ id, label }) => [id, label]));

  return (
    <>
      {layout && (
        <DiagramCanvasView width={layout.width} height={layout.height}>
          {layout.edges.map(({ edge, path }, index) => (
            <CanvasArrowView
              key={`${edge.from}:${edge.to}:${index}`}
              path={path}
              {...pathEnd(path)}
            />
          ))}
          {layout.edges.map(
            ({ edge, label }, index) =>
              edge.label &&
              label && (
                <CanvasTextView
                  key={`${edge.from}:${edge.to}:${index}`}
                  box={label}
                  align={layout === layouts[0] && label.height > 16 ? "bottom" : "middle"}
                  solid={layout !== layouts[0] || label.height === 16}
                >
                  {edge.label}
                </CanvasTextView>
              ),
          )}
          {nodes.map((node) => {
            const box = layout.boxes.get(node.id);

            return (
              box && (
                <CanvasBoxView key={node.id} box={box}>
                  <DiagramBoxView
                    label={node.label}
                    detail={node.detail}
                    change={node.change}
                    fill
                  />
                </CanvasBoxView>
              )
            );
          })}
        </DiagramCanvasView>
      )}
      <DiagramStepsView hidden={layout !== undefined || width === 0}>
        {nodes.map((node) => (
          <DiagramStepView key={node.id}>
            <DiagramBoxView label={node.label} detail={node.detail} change={node.change} />
            {edges
              .filter(({ from }) => from === node.id)
              .map((edge) => (
                <DiagramLinkView
                  key={`${edge.to}:${edge.label ?? ""}`}
                  to={names.get(edge.to) ?? edge.to}
                  label={edge.label}
                />
              ))}
          </DiagramStepView>
        ))}
      </DiagramStepsView>
    </>
  );
}

function SequenceDiagram({ diagram, width }: { diagram: Sequence; width: number }) {
  const { actors, messages } = diagram;
  const step = Math.min(widestActor, Math.floor(width / actors.length));
  const drawn = step >= narrowestActor;
  const centre = (actor: string) => step * (actors.indexOf(actor) + 0.5);
  let bottom = actorHeight + 8;

  const rows = messages.map((message) => {
    const from = centre(message.from);
    const to = centre(message.to);
    const own = message.from === message.to;
    const room = own ? step - 56 : Math.abs(to - from) - 20;
    const lines = Math.max(1, Math.ceil((message.text.length * 6.8) / room));
    const height = lines * 16;
    const last = own && message.from === actors.at(-1);
    const top = bottom;

    bottom += own ? Math.max(height, 24) + 18 : height + 20;

    return own
      ? {
          message,
          path: `M ${from} ${top + 8} L ${from + (last ? -34 : 34)} ${top + 8} L ${from + (last ? -34 : 34)} ${top + 30} L ${from + (last ? -3 : 3)} ${top + 30}`,
          text: {
            x: last ? from - 42 - room : from + 42,
            y: top + 19 - height / 2,
            width: room,
            height,
          },
        }
      : {
          message,
          path: `M ${from} ${top + height + 8} L ${to + (to > from ? -3 : 3)} ${top + height + 8}`,
          text: { x: Math.min(from, to) + 10, y: top + 4, width: room, height },
        };
  });

  return (
    <>
      {drawn && (
        <DiagramCanvasView width={step * actors.length} height={bottom + 8}>
          {actors.map((actor) => (
            <CanvasLifelineView key={actor} x={centre(actor)} from={actorHeight} to={bottom + 8} />
          ))}
          {rows.map(({ message, path, text }, index) => (
            <g key={`${message.text}:${index}`}>
              <CanvasArrowView path={path} change={message.change} {...pathEnd(path)} />
              <CanvasTextView box={text} align="middle" solid>
                {message.text}
              </CanvasTextView>
            </g>
          ))}
          {actors.map((actor) => (
            <CanvasBoxView
              key={actor}
              box={{ x: centre(actor) - step / 2 + 6, y: 0, width: step - 12, height: actorHeight }}
            >
              <div className="flex h-full items-center justify-center rounded-control border bg-card px-2">
                <span className="truncate text-body weight-semibold">{actor}</span>
              </div>
            </CanvasBoxView>
          ))}
        </DiagramCanvasView>
      )}
      <DiagramStepsView hidden={drawn || width === 0}>
        {messages.map((message, index) => (
          <DiagramMessageView
            key={`${message.text}:${index}`}
            from={message.from}
            to={message.to}
            text={message.text}
            change={message.change}
          />
        ))}
      </DiagramStepsView>
    </>
  );
}

function changesOf(diagram: Diagram): ReadonlySet<string> {
  switch (diagram.type) {
    case "flow":
      return new Set(diagram.nodes.map(({ change }) => change));
    case "sequence":
      return new Set(diagram.messages.map(({ change }) => change));
    case "comparison":
      return new Set();
  }
}

export function GuideDiagram({ diagram }: { diagram: Diagram }) {
  const [canvas, width] = useWidth<HTMLDivElement>();
  const changes = changesOf(diagram);

  return (
    <DiagramView
      ref={canvas}
      title={diagram.title}
      added={changes.has("added")}
      changed={changes.has("changed")}
      removed={changes.has("removed")}
    >
      {diagram.type === "flow" && <FlowDiagram diagram={diagram} width={width} />}
      {diagram.type === "sequence" && <SequenceDiagram diagram={diagram} width={width} />}
      {diagram.type === "comparison" && (
        <ComparisonView
          before={diagram.before.map((box) => (
            <DiagramBoxView
              key={box.label}
              label={box.label}
              detail={box.detail}
              change="removed"
            />
          ))}
          after={diagram.after.map((box) => (
            <DiagramBoxView key={box.label} label={box.label} detail={box.detail} change="added" />
          ))}
        />
      )}
    </DiagramView>
  );
}
