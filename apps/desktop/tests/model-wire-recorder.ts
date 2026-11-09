import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { Option, Schema } from "effect";

// SAFETY: one Anthropic Messages request as the model received it, reduced to what proves where an effort change landed. Auth headers are never kept.
export interface WireRequest {
  readonly index: number;
  readonly at: number;
  readonly sessionId: string | null;
  // SAFETY: the request-level effort; Pi keeps it fixed for models with supportsMidConvoEffort because it is part of the cached prompt.
  readonly requestEffort: string | null;
  // SAFETY: the effort-only system messages in order; the last one is the level this request runs at.
  readonly markers: readonly string[];
  readonly messages: readonly string[];
  readonly cacheReadTokens: number | null;
  readonly inputTokens: number | null;
}

const Body = Schema.Struct({
  model: Schema.String,
  output_config: Schema.optional(Schema.Struct({ effort: Schema.String })),
  messages: Schema.Array(Schema.Unknown),
});

const Marker = Schema.Struct({
  role: Schema.Literal("system"),
  output_config: Schema.Struct({ effort: Schema.String }),
});

const decodeBody = Schema.decodeUnknownOption(Schema.fromJsonString(Body));
const decodeMarker = Schema.decodeUnknownOption(Marker);

const CatalogEntry = Schema.Record(Schema.String, Schema.Unknown);
const Catalog = Schema.Record(Schema.String, Schema.Record(Schema.String, CatalogEntry));
const decodeCatalog = Schema.decodeUnknownSync(Schema.fromJsonString(Catalog));

const dropped = new Set([
  "host",
  "connection",
  "content-length",
  "accept-encoding",
  "transfer-encoding",
]);

function forwardHeaders(headers: IncomingHttpHeaders): Headers {
  const forwarded = new Headers();

  for (const [name, value] of Object.entries(headers))
    if (value !== undefined && !dropped.has(name))
      forwarded.set(name, Array.isArray(value) ? value.join(", ") : value);

  return forwarded;
}

const firstNumber = (text: string, field: string): number | null => {
  const found = new RegExp(`"${field}":\\s*(\\d+)`).exec(text)?.[1];

  return found === undefined ? null : Number(found);
};

// SAFETY: a local pass-through for one chat model: Pi sends that model's requests here (its catalog entry, copied unchanged except baseUrl), the proxy forwards them to the real endpoint and streams the answer back, recording each request body and the usage the provider reports.
export async function recordModelWire(options: {
  readonly catalogFile: string;
  readonly api: string;
  readonly modelId: string;
  readonly provider: string;
  readonly upstream: string;
  readonly dataDirectory: string;
}) {
  const requests: WireRequest[] = [];
  const decoder = new TextDecoder();

  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];

    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));

    const raw = Buffer.concat(chunks);
    const body = decodeBody(raw.toString("utf8"));

    const answer = await fetch(`${options.upstream}${incoming.url ?? ""}`, {
      method: incoming.method,
      headers: forwardHeaders(incoming.headers),
      body: raw.length > 0 ? raw : undefined,
    });

    const headers: Record<string, string> = {};

    answer.headers.forEach((value, name) => {
      if (!["content-encoding", "content-length", "transfer-encoding"].includes(name))
        headers[name] = value;
    });

    outgoing.writeHead(answer.status, headers);

    let text = "";
    const reader = answer.body?.getReader();

    for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
      outgoing.write(read.value);
      text += decoder.decode(read.value, { stream: true });
    }

    outgoing.end();

    if (Option.isNone(body) || body.value.model !== options.modelId) return;

    const header = incoming.headers["x-session-id"] ?? incoming.headers["x-session-affinity"];

    requests.push({
      index: requests.length + 1,
      at: Date.now(),
      sessionId: Array.isArray(header) ? (header[0] ?? null) : (header ?? null),
      requestEffort: body.value.output_config?.effort ?? null,
      markers: body.value.messages.flatMap((message) =>
        Option.match(decodeMarker(message), {
          onNone: () => [],
          onSome: (marker) => [marker.output_config.effort],
        }),
      ),
      // SAFETY: Anthropic's cache_control breakpoint moves to the newest message on every request by design, so it is left out when comparing what an earlier request already sent.
      messages: body.value.messages.map((message) =>
        JSON.stringify(message, (key: string, value: Schema.Json) =>
          key === "cache_control" ? undefined : value,
        ),
      ),
      cacheReadTokens: firstNumber(text, "cache_read_input_tokens"),
      inputTokens: firstNumber(text, "input_tokens"),
    });
  });

  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));

  const { port } = server.address() as AddressInfo; // SAFETY: a TCP listener bound to 127.0.0.1 always reports an AddressInfo.
  const catalog = decodeCatalog(
    await readFile(
      path.join(
        process.cwd(),
        "..",
        "..",
        "node_modules",
        "@earendil-works",
        "pi-ai",
        "dist",
        "providers",
        "data",
        options.catalogFile,
      ),
      "utf8",
    ),
  );

  const entry = catalog[options.api]?.[`chat:${options.modelId}`];

  if (!entry) throw new Error(`Pi's catalog has no ${options.modelId} on ${options.api}`);

  const upstreamPath = new URL(String(entry.baseUrl)).pathname.replace(/\/$/, "");
  const piDirectory = path.join(options.dataDirectory, "pi");

  await mkdir(piDirectory, { recursive: true, mode: 0o700 });
  await writeFile(
    path.join(piDirectory, "models.json"),
    JSON.stringify({
      providers: {
        [options.provider]: {
          models: [{ ...entry, baseUrl: `http://127.0.0.1:${port}${upstreamPath}` }],
        },
      },
    }),
  );

  return {
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
