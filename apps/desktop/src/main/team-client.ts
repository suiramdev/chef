import { routeSendsTokenInClear } from "@chef/client-runtime/links";
import { isPrivateOverlayHost } from "@chef/protocol";
import {
  TeamFailure,
  TeamHostInfo,
  TeamHostVersion,
  teamProtocolVersion,
  type TeamErrorCode,
} from "@chef/protocol/team";
import { Option, Schema } from "effect";

const requestTimeoutMs = 15_000;

export class TeamRequestFailed extends Error {
  constructor(
    message: string,
    readonly code: TeamErrorCode | "unreachable" | "not-a-team-host" | null = null,
  ) {
    super(message);
  }
}

const decodeFailure = Schema.decodeUnknownOption(TeamFailure);
const decodeVersion = Schema.decodeUnknownOption(TeamHostVersion);

export function teamHostUrl(value: string): string {
  const typed = value.trim();
  const bare = URL.parse(`http://${typed}`);
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed)
    ? URL.parse(typed)
    : bare && !isPrivateOverlayHost(bare.hostname)
      ? URL.parse(`https://${typed}`)
      : bare;

  if (typed === "" || !url || !["http:", "https:"].includes(url.protocol))
    throw new TeamRequestFailed("Enter the team host's address, like https://team.example.com.");

  if (routeSendsTokenInClear({ url: url.origin }))
    throw new TeamRequestFailed(
      "Use https for this address. Plain http only works on this computer or a private network like Tailscale.",
    );

  return url.origin;
}

const notATeamHost = () =>
  new TeamRequestFailed(
    "Something answers at this address, but it isn't a Chef team host. Check the address.",
    "not-a-team-host",
  );

export type TeamCall<Body> = {
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  readonly path: string;
  readonly token?: string;
  readonly body?: Body;
};

async function send<Body>(url: string, { method, path, token, body }: TeamCall<Body>) {
  const headers = new Headers({ "Content-Type": "application/json" });

  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(requestTimeoutMs),
  }).catch(() => {
    throw new TeamRequestFailed(
      "Chef can't reach this team host. Check the address, and that the team host is running.",
      "unreachable",
    );
  });

  if (response.status === 204) return null;

  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    if ([502, 503, 504].includes(response.status) && Option.isNone(decodeFailure(answer)))
      throw new TeamRequestFailed(
        "Chef can't reach this team host: the proxy in front of it says it isn't running.",
        "unreachable",
      );

    const failure = Option.getOrThrowWith(decodeFailure(answer), notATeamHost);

    throw new TeamRequestFailed(failure.message, failure.error);
  }

  return answer;
}

export async function callTeam<S extends Schema.Decoder<unknown>, Body = undefined>(
  url: string,
  schema: S,
  call: TeamCall<Body>,
): Promise<S["Type"]> {
  return Option.getOrThrowWith(
    Schema.decodeUnknownOption(schema)(await send(url, call)),
    notATeamHost,
  );
}

export async function endTeamSession(url: string, token: string): Promise<void> {
  await send(url, { method: "DELETE", path: "/v1/session", token });
}

export async function teamHostInfo(url: string): Promise<TeamHostInfo> {
  const answer = await send(url, { method: "GET", path: "/v1/team" });
  const version = Option.getOrThrowWith(decodeVersion(answer), notATeamHost);

  if (version.teamProtocolVersion !== teamProtocolVersion)
    throw new TeamRequestFailed(
      `This team host speaks team protocol ${version.teamProtocolVersion}; this app speaks ${teamProtocolVersion}. Update Chef on one side.`,
    );

  return Option.getOrThrowWith(Schema.decodeUnknownOption(TeamHostInfo)(answer), notATeamHost);
}
