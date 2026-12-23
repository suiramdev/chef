import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

import { Schema } from "effect";

export type FakeGitHubAccount = {
  readonly id: number;
  readonly login: string;
  readonly name: string | null;
  readonly emails: ReadonlyArray<{
    readonly email: string;
    readonly primary: boolean;
    readonly verified: boolean;
  }>;
};

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));

export async function startFakeGitHub() {
  const client = {
    id: `Iv1.${randomBytes(8).toString("hex")}`,
    secret: randomBytes(20).toString("hex"),
  };

  const codes = new Map<string, { account: FakeGitHubAccount; redirect: string }>();
  const tokens = new Map<string, FakeGitHubAccount>();
  let account: FakeGitHubAccount | null = null;

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://github.invalid");
    const json = <Body>(status: number, body: Body) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));

    if (url.pathname === "/login/oauth/authorize") {
      const redirect = url.searchParams.get("redirect_uri") ?? "";

      if (url.searchParams.get("client_id") !== client.id || !URL.canParse(redirect)) {
        response.writeHead(404).end();

        return;
      }

      const back = new URL(redirect);

      back.searchParams.set("state", url.searchParams.get("state") ?? "");

      if (account) {
        const code = randomBytes(10).toString("hex");

        codes.set(code, { account, redirect });
        back.searchParams.set("code", code);
      } else back.searchParams.set("error", "access_denied");

      response.writeHead(302, { Location: back.toString() }).end();

      return;
    }

    if (url.pathname === "/login/oauth/access_token") {
      let body = "";

      request.on("data", (chunk) => {
        body += String(chunk);
      });

      request.on("end", () => {
        const form = new URLSearchParams(body);
        const granted = codes.get(form.get("code") ?? "");

        codes.delete(form.get("code") ?? "");

        if (
          !granted ||
          form.get("client_id") !== client.id ||
          form.get("client_secret") !== client.secret ||
          form.get("redirect_uri") !== granted.redirect
        ) {
          json(200, { error: "bad_verification_code" });

          return;
        }

        const token = `gho_${randomBytes(18).toString("hex")}`;

        tokens.set(token, granted.account);
        json(200, { access_token: token, token_type: "bearer", scope: "user:email" });
      });

      return;
    }

    const holder = tokens.get((request.headers.authorization ?? "").replace("Bearer ", ""));

    if (!holder) json(401, { message: "Bad credentials" });
    else if (url.pathname === "/api/v3/user")
      json(200, { id: holder.id, login: holder.login, name: holder.name });
    else if (url.pathname === "/api/v3/user/emails") json(200, [...holder.emails]);
    else json(404, { message: "Not Found" });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    environment: {
      CHEF_TEAM_GITHUB_URL: `http://127.0.0.1:${decodeAddress(server.address()).port}`,
      CHEF_TEAM_GITHUB_CLIENT_ID: client.id,
      CHEF_TEAM_GITHUB_CLIENT_SECRET: client.secret,
    },
    issuedTokens: () => [...tokens.keys()],
    signInAs: (next: FakeGitHubAccount | null) => {
      account = next;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export type FakeGitHub = Awaited<ReturnType<typeof startFakeGitHub>>;
