#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const endpoint = args.at(-1) ?? "";
const hostname = args[args.indexOf("--hostname") + 1] ?? "";
const method = args.includes("--method") ? args[args.indexOf("--method") + 1] : "GET";
const paginate = args.includes("--paginate");
const outputIdx = args.indexOf("--output");
const output = outputIdx >= 0 ? args[outputIdx + 1] : "json";

appendFileSync(process.env.FAKE_GLAB_LOG, `${JSON.stringify(args)}\n`);

const routesPath = process.env.FAKE_GLAB_ROUTES;
const { mode, routes } = JSON.parse(readFileSync(routesPath, "utf8"));

if (mode === "sign-in") {
  process.stdout.write('{"message":"401 Unauthorized"}');
  process.stderr.write("glab: 401 Unauthorized (HTTP 401)\n");
  process.exit(1);
}

const path = endpoint.split("?")[0];

const keys =
  method === "GET"
    ? [`${hostname} ${endpoint}`, `${hostname} ${path}`]
    : [`${hostname} ${method} ${endpoint}`, `${hostname} ${method} ${path}`];

let body = keys.map((key) => routes[key]).find((value) => value !== undefined);

if (body === undefined) {
  process.stdout.write('{"message":"404 Not Found"}');
  process.stderr.write("glab: 404 Not Found (HTTP 404)\n");
  process.exit(1);
}

const queued = body?.queue;

if (Array.isArray(queued)) {
  const next = queued.shift();
  writeFileSync(routesPath, JSON.stringify({ mode, routes }));
  body = next;
}

if (body?.status >= 400) {
  process.stdout.write(JSON.stringify(body.error));
  process.stderr.write(`glab: HTTP ${body.status}\n`);
  process.exit(1);
}

if (paginate && Array.isArray(body)) {
  const perPage = Number(new URLSearchParams(endpoint.split("?")[1] ?? "").get("per_page") || 100);

  if (output === "ndjson") {
    for (const item of body) process.stdout.write(`${JSON.stringify(item)}\n`);
  } else {
    for (let i = 0; i < body.length; i += perPage) {
      process.stdout.write(JSON.stringify(body.slice(i, i + perPage)));
    }
  }

  process.exit(0);
}

process.stdout.write(JSON.stringify(body));
