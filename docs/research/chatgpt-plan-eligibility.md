# ChatGPT plan usage eligibility for Chef

Research for [#45](https://github.com/Romariin/chef-new/issues/45), under [#44](https://github.com/Romariin/chef-new/issues/44). Sources retrieved 2026-10-06. Verdict: **conditions; not a completed authorization experiment**.

## Eligibility and approval

OpenAI explicitly documents ChatGPT plan usage for **open-source and locally hosted apps**. An app can request permission for eligible Responses API requests; this does not expose ChatGPT conversations or other account context. Paid or remotely hosted apps are directed to an [interest form](https://openai.com/form/sign-in-with-chatgpt-interest/) instead. The direct dynamic-registration flow requires **neither a client secret nor a partner API key**. These sources establish a supported route, not proof that a particular Chef account/workspace has consented or that every distribution model is eligible. [Overview](https://developers.openai.com/siwc/token-sharing-open-source/), [registration](https://developers.openai.com/siwc/token-sharing-open-source/sign-in).

Repository evidence: `gh api repos/Romariin/chef-new --jq '{visibility,private,license:.license.spdx_id}'` returned `{"license":null,"private":true,"visibility":"private"}`. Chef's documented architecture is locally hosted. Private visibility and missing GitHub license metadata do not prove OpenAI ineligibility, but do not establish open-source distribution either. Confirm the intended distribution/charging model before claiming that the OSS/local route covers a shipped product. Do not treat the interest form as approval already granted.

## Required registration and trust boundaries

- Persist a stable opaque **host ID** (`ext_agent_host_id`) before first sign-in; app restarts do not create a new host.
- Initial authorization uses `dynamic_agent_client` and the app's actual consistent `agent_name_hint`. Save the returned issued `client_id` (for example `oaiapp_…`); use it, not the dynamic entrypoint, for code exchange and subsequent sign-ins.
- Use system-browser authorization, fresh state/nonce, PKCE S256, and an HTTP `127.0.0.1` loopback callback. Only its port may vary on later sign-ins; preserve scheme, host and path. Scopes include `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`, resource `https://api.openai.com/v1`.
- Verify ID-token signature with published JWKS, issuer, issued-client audience, expiration and nonce; verify subject on reauthorization. Confirm the **granted** plan-usage scope before inference. Keep account/workspace registrations separate even if emails match.
- Protect credentials locally, write atomically with owner-only permissions, serialize rotating refreshes, and revoke the renewable session on sign-out. Never log tokens or expose them in renderer/browser storage or tickets. Never put access or refresh tokens in URLs; send a retained ID token as `id_token_hint` only to OpenAI's authorization endpoint, and redact authorization URLs containing that hint from diagnostics.

Sources: [overview](https://developers.openai.com/siwc/token-sharing-open-source/), [sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in), [accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions).

## Inference, limits and official Codex integration

Use public `https://api.openai.com/v1/responses`, **not ChatGPT backend-api endpoints**, with `store: false` and `stream: true`. Discover current account-specific models through `/v1/models`; a Codex bundled catalog is not an entitlement check. Consume the terminal event: only `response.completed` proves successful inference. Usage errors can arrive after streaming starts. [Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference).

OpenAI supplies an official `codex app-server --listen stdio://` integration using a Responses provider, `env_key="ACCESS_TOKEN"`, `requires_openai_auth=false`, and `supports_websockets=false`. The app passes its own access token only to the child environment, identifies itself through `initialize.clientInfo`, stores native thread IDs and resumes threads. After refreshing the token, restart app-server with the new token and resume. No separate Codex sign-in is required for this configuration. [Codex app-server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server).

Preview restrictions include unsupported Responses fields/tools, no persistent HTTP continuation through `previous_response_id`, and explicit history in input. App-server local history/resume still works with `store: false`; local shell/MCP execution is separate from unsupported hosted Responses tools. Plus users share a five-hour allowance across apps; Pro users do not have that five-hour limit. User-controlled app limits/credits still matter: link to ChatGPT usage settings. [Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations), [accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions).

Provider UX guidance requires **Continue with ChatGPT** for the sign-in action, first-use plan confirmation, a visible plan-use indication, and **Manage usage** links/actions. This differs from the current ticket's generic “Connect with ChatGPT” wording and should inform implementation copy without silently rewriting the specification. [UI/UX guidelines](https://developers.openai.com/siwc/ui-ux-guidelines).

## Evidence boundary and remaining acceptance

No OAuth listener, authorization URL, browser sign-in, credential read, token exchange, account/model request or inference was initiated. Only public documentation and credential-free repository metadata were inspected. There are no experimental tokens to remove. Documentation establishes a conditional supported route; it is **not** a successful consent or real-generation result.

The remaining #45 acceptance criterion requires a real throwaway experiment outside the product, reaching OpenAI consent and recording the user's own completion or refusal. That action is intentionally deferred while the user is unavailable; no agent should sign in on their behalf. Record only sanitized success/refusal and reason, verify identity/scopes without logging secrets, revoke/clear experiment credentials afterwards, then publish the final go/no-go/conditions verdict on #45 and #44. Until that observation exists, keep #45 open with `needs-info`; dependent #52 remains blocked. Native Claude/Codex profile work does not depend on this consent result.
