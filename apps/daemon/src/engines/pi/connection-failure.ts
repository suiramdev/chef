const connectionFailure = new RegExp(
  [
    "timed? ?out",
    "timeout",
    "network.?error",
    "connection.?(?:error|refused|lost|closed|reset)",
    "connection to the provider was reset",
    "socket connection was closed",
    "socket hang up",
    "other side closed",
    "fetch failed",
    "request to \\S+ failed, reason:",
    "getaddrinfo",
    "(?<![a-z0-9_])(?:ECONNRESET|ECONNABORTED|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN)(?![a-z0-9_])",
    "^terminated$",
    "reset before headers",
    "websocket.?(?:closed|error)",
    "stream disconnected before completion",
    "http2 request did not get a response",
  ].join("|"),
  "i",
);

export const isConnectionFailure = (message: string): boolean => connectionFailure.test(message);
