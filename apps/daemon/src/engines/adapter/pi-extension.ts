const transport = `import { request } from "node:http";

const gateway = process.env.CHEF_GATEWAY;

const post = (url, body, signal) =>
  new Promise((resolve, reject) => {
    const sent = request(
      url,
      {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...body.headers,
        },
      },
      (response) => {
        const chunks = [];

        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            session: response.headers["mcp-session-id"],
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );

    sent.on("error", reject);
    sent.end(JSON.stringify(body.json));
  });

`;

const tools = `const connect = (url) => {
  let session;
  let next = 0;

  return async (method, params, signal) => {
    const id = ++next;
    const answered = await post(
      url,
      {
        headers: session ? { "mcp-session-id": session } : {},
        json: { jsonrpc: "2.0", id, method, params },
      },
      signal,
    );

    session = answered.session ?? session;

    const messages = answered.text.startsWith("{")
      ? [JSON.parse(answered.text)]
      : answered.text
          .split("\\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => JSON.parse(line.slice(5)));

    const message = messages.find((item) => item.id === id);

    if (!message) throw new Error("The tool server sent no answer.");
    if (message.error) throw new Error(message.error.message);

    return message.result;
  };
};

const offer = async (pi, name, url) => {
  const call = connect(url);

  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1" },
  });

  const { tools } = await call("tools/list", {});

  for (const tool of tools)
    pi.registerTool({
      name: (name + "_" + tool.name).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64),
      label: tool.title ?? tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema,
      execute: async (_id, params, signal) => {
        const result = await call("tools/call", { name: tool.name, arguments: params }, signal);

        if (result.isError)
          throw new Error(result.content.map((part) => part.text ?? "").join("\\n"));

        return {
          content: result.content.filter((part) => part.type === "text" || part.type === "image"),
          details: {},
          terminate: result._meta?.["chef/endsTurn"] === true,
        };
      },
    });
};

`;

const gate = `export default async function (pi) {
  pi.on("tool_call", async (event) => {
    const refused = { block: true, reason: "Chef could not approve this tool call." };

    if (!gateway) return refused;

    try {
      const answered = await post(gateway + "/hook", {
        json: {
          hook_event_name: "PreToolUse",
          tool_name: event.toolName,
          tool_input: event.input,
          tool_use_id: event.toolCallId,
        },
      });

      if (answered.status === 204) return undefined;
      if (answered.status !== 200) return refused;

      return { block: true, reason: JSON.parse(answered.text).reason };
    } catch {
      return refused;
    }
  });
`;

const registration = `
  if (!gateway) return;

  await offer(pi, "chef", gateway + "/mcp");

  await Promise.allSettled(
    JSON.parse(process.env.CHEF_MCP_SERVERS ?? "[]").map(({ name, url }) => offer(pi, name, url)),
  );
`;

export const gateExtension = `${transport}${gate}}\n`;

export const piExtension = `${transport}${tools}${gate}${registration}}\n`;
