# RFC 0006: servers and organizations

- Status: accepted for servers, the desktop client, organizations, shared missions, continuing a local mission on a server, and the phone app, except for the [open questions](#11-open-questions)
- Supersedes: [RFC 0001, remote environments](./0001-remote-environments.md) and its [benchmark annex](./0001-remote-environments-benchmark.md)
- Issues: [#302](https://github.com/suiramdev/chef/issues/302) (the whole design), [#346](https://github.com/suiramdev/chef/issues/346), [#401](https://github.com/suiramdev/chef/issues/401), [#403](https://github.com/suiramdev/chef/issues/403), [#404](https://github.com/suiramdev/chef/issues/404), [#402](https://github.com/suiramdev/chef/issues/402), [#434](https://github.com/suiramdev/chef/issues/434), [#435](https://github.com/suiramdev/chef/issues/435), [#436](https://github.com/suiramdev/chef/issues/436), [#437](https://github.com/suiramdev/chef/issues/437), [#463](https://github.com/suiramdev/chef/issues/463), [#464](https://github.com/suiramdev/chef/issues/464), [#465](https://github.com/suiramdev/chef/issues/465), [#466](https://github.com/suiramdev/chef/issues/466), [#467](https://github.com/suiramdev/chef/issues/467), [#468](https://github.com/suiramdev/chef/issues/468), [#469](https://github.com/suiramdev/chef/issues/469), [#303](https://github.com/suiramdev/chef/issues/303), [#351](https://github.com/suiramdev/chef/issues/351)
- Model: Dray's [servers plan](https://github.com/monorepo-labs/dray/blob/main/apps/desktop/SERVERS-PLAN.md) and [remote access](https://github.com/monorepo-labs/dray/blob/main/apps/docs/content/reference/remote-access.mdx)

This RFC records decisions made in those issues. Anything they leave open is listed in [open questions](#11-open-questions), not answered here.

| Part                                            | State when this was written                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standalone daemon (#346)                        | Built. Where it is published is open.                                                                                                                                                                                                                                                                                                                                                    |
| No accounts in the daemon (#401)                | Built, [PR #408](https://github.com/suiramdev/chef/pull/408).                                                                                                                                                                                                                                                                                                                            |
| Desktop app connected to several servers (#403) | Built, [PR #414](https://github.com/suiramdev/chef/pull/414).                                                                                                                                                                                                                                                                                                                            |
| Server picker in the composer (#404)            | Designed, open [PR #440](https://github.com/suiramdev/chef/pull/440).                                                                                                                                                                                                                                                                                                                    |
| Organizations (#402, #434–#437, #463–#466)      | Settled. Initial slice open in PRs [#439](https://github.com/suiramdev/chef/pull/439), [#441](https://github.com/suiramdev/chef/pull/441), [#443](https://github.com/suiramdev/chef/pull/443) and [#444](https://github.com/suiramdev/chef/pull/444); renaming, multiple organizations, server access grants, per-person daemon filtering and desktop support (#463–#466) are not built. |
| Sharing a mission (#303)                        | Settled. Not built.                                                                                                                                                                                                                                                                                                                                                                      |
| Continuing a local mission on a server (#467)   | Settled. Not built.                                                                                                                                                                                                                                                                                                                                                                      |
| Personal model accounts (#468)                  | Mainly settled; one open question (access revocation). Not built.                                                                                                                                                                                                                                                                                                                        |
| Phone app (#351, #469)                          | Settled except distribution. Prototype in `apps/mobile`.                                                                                                                                                                                                                                                                                                                                 |

## 1. Summary

A user runs the Chef daemon on machines they choose and uses all of them from one Chef client. The client is one screen connected to every server at once. A mission starts on a server the user picks and stays there.

Separately, users can join zero, one or several **organizations** to share servers and missions with other people. An organization is hosted apart from servers, by the users themselves. **Local** means no organization: **This computer**, and paired servers not linked to one.

## 2. Servers, organizations and missions

|                | **Server**                                                                                              | **Organization**                                                                                       | **Mission**                                              |
| -------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| What it is     | A machine running the Chef daemon (`chef-daemon`). Projects, missions, terminals and agents live on it. | People, their roles, and the servers each of them can use.                                             | Work on one server, private to its creator until shared. |
| Who uses it    | Its owner, through paired devices, and the members given access to it.                                  | Its members, after they sign in from a client.                                                         | Its creator, and the people it is shared with.           |
| What it knows  | Devices (paired, with scopes, revocable), missions, and the linked organization's public key.           | People, roles, invites, and the linked servers with who can use each. Never missions' data or devices. | Its server.                                              |
| Who hosts it   | The user, on any supported machine (#346). **This computer** is the desktop's own server.               | The user, on an **organization host** (`chef-organization`), apart from servers (#402).                | Its server.                                              |
| Where it shows | Settings → Servers, the composer's server picker, the server name on missions.                          | Settings → Organizations, the composer's server picker groups, the share control of a mission.         | The sidebar, one list across every server.               |

A user may host a server, an organization, or both, and the two may run on the same machine — though operators are warned not to run them under the same OS account (see [Section 8](#8-organizations-server-access-and-shared-missions)).

Words follow the table:

- A person can be in **zero, one or several organizations** at once. **Local** means no organization: This computer, and paired servers not linked to an organization.
- "Server" never means a group of people. "Organization" and "member" never mean a machine.
- "Team" and "instance" are no longer used. (For history, #434 to #437 built the initial single-group slice under the earlier name before #463 renames it.)
- RFC 0001's "environment" is now a server. The protocol keeps the older word in some names, such as `environmentId` in `hello` and `EnvironmentConnection` in `packages/client-runtime`.

Accounts once lived in the daemon (#347). They were removed because they made a server hold people.

## 3. Running a server

The [daemon README](../../apps/daemon/README.md) has the commands and configuration. The decisions are:

- **Hosts**: Linux x64, Linux arm64 and macOS arm64.
- **Distribution**: a tarball per platform, with Node.js bundled and native modules prebuilt, plus an install script. There is also a Docker image. The host needs neither the desktop app nor its own Node.js.
- **Supervision**: `chef-daemon install-service` installs a systemd user unit with linger on Linux, or a launchd agent on macOS. Docker relies on its restart policy.
- **Updates**: run the install script again, or pull a new image. There is no self-update command.
- **Version skew**: a client refuses a server with another protocol major version. It detects features by capability, never by version number, and warns when a server is older than itself. Today `protocolVersion` is a single integer, so any difference counts as another major version.

The desktop app still starts its own daemon and works with that one alone.

## 4. Network

```text
  desktop or phone client                             server
┌────────────────┐   wss://   ┌─────────────────┐  ws://127.0.0.1  ┌─────────────┐
│ Electron main  ├───────────►│ overlay network ├─────────────────►│ chef-daemon │
│ or phone app   │            │ or reverse proxy│                  └─────────────┘
│                │            └─────────────────┘
│                │   <dataDir>/daemon.sock     ┌───────────────────────────────┐
│                ├────────────────────────────►│ This computer's daemon        │
└────────────────┘                             └───────────────────────────────┘
```

- Clients reach a server through an overlay network (Tailscale, NetBird) or a reverse proxy (Caddy, nginx) that terminates TLS.
- The daemon listens on loopback and never terminates TLS itself. The TCP listener is off until its owner turns it on.
- Exposing the daemon's port directly to the internet is not supported.
- There is no Chef-hosted relay.

Two setups in the code bind something other than loopback. The daemon can listen on the machine's own overlay address, where the overlay encrypts the traffic. In Docker it listens on `0.0.0.0` inside the container, and the README publishes that port on the host's loopback only.

Clients use `wss://`. They use plain `ws://` only for loopback and overlay addresses.

## 5. Access to a server

A server has **one owner**. It has no users, invites, roles, passwords or sign-in. The owner's access is a **device** paired with it; organization members reach a linked server with signed member tokens instead (see [Section 8](#8-organizations-server-access-and-shared-missions)).

- **Pairing**: a short code or a secret link, from the desktop's Devices settings or from `chef-daemon pair`. An offer works once and expires after five minutes by default. `chef-daemon pair` needs the local socket, so only someone logged in to the server can run it.
- **Tokens**: each device gets its own token. The server stores only a hash of it.
- **Scopes**: every command declares what it needs, one of `read`, `operate`, `git`, `terminal` or `admin`. A device holds the scopes it was granted, and pairing can narrow an offer's scopes but never widen them. `chef-daemon pair` offers every scope, since it adds the owner's own client.
- **Revocation**: the owner can revoke a device at any time, which closes its connections.
- **Local socket**: the Unix socket needs no token and holds `admin`. The permissions on the socket file protect it.
- **Visibility**: every paired device belongs to the owner and sees every mission on the server. Organization member connections carry the member's verified actor and see only missions they created or that are shared with them (see [Section 8](#8-organizations-server-access-and-shared-missions)).
- **Authors**: every action records its actor. A message sent from a paired device is attributed to the server's owner (when the server is linked to an organization, linking records the owner's member id so the owner is the same person from a paired device and through the organization; otherwise `personId: null`).

The daemon also accepts one static token from its configuration, `CHEF_DAEMON_TOKEN`, for scripts.

The [pairing protocol reference](./assets/0001-pairing-protocol.md) still applies. It gives the exact commands, errors and limits.

## 6. Desktop client

The desktop app is one screen, connected to every added server at once. It has no switcher, no sign-in screen for servers and no full-window offline screen.

### Connections

- Electron main keeps the list of servers: an id minted when the server is added, a name, an address and a device token. It holds one connection per server through `packages/client-runtime`.
- Tokens (both device tokens and organization session or member tokens) are encrypted with `safeStorage` and never reach the renderer, which names a server or organization only by its id. When the system has no usable keychain, the app refuses to add a server rather than store its token in plain text.
- **This computer** is the daemon the desktop app starts, reached over the Unix socket. It is always first, cannot be removed, and works as it did before.
- After joining an organization, the servers the person can use appear alongside This computer and paired servers without pairing (#466). A server the person both paired and has access to appears once and uses the pairing.
- Every daemon id the renderer keeps is qualified by its server, so two servers never collide. In the code a remote id becomes `<server>~<uuid>`, and This computer's ids stay bare. A request goes to the server its ids name, and a request naming two servers is refused.

### Settings → Servers

- The page lists This computer first, then each added server with its status: connected, connecting, offline, incompatible (with both versions), off or refused (for a server that no longer accepts this device's token).
- **Add server** takes an address and a pairing code, or a link. It saves the server only once pairing works.
- A server can be turned off, renamed or removed. Removing it forgets the server and its token on this computer. Nothing on the server stops, and the device stays paired until the owner revokes it there.
- A server's menu offers **Link to…** to link it to one of the organizations the person joined.
- Settings for data a server owns act on This computer only at first: projects, agents and their chats, skills, MCP servers, model providers and devices. A server picker on those pages comes later.

### Missions

- One sidebar lists missions from every connected server. A mission on a remote server shows the server's name; one on This computer shows none.
- When a server goes offline, its missions stay in the sidebar, dimmed, and keep running there. An open one says `<server> is offline`, with **Try again**. Missions on other servers are not affected.
- The missions of an incompatible server cannot be opened.
- What a member can't do on an organization's server isn't offered: terminals, adding a project, or that server's settings (#466).

The app keeps a remote server's missions in memory only. If it starts while a server is offline, that server's missions appear once it connects.

## 7. Composer and continuing a local mission

### Server picker (#404, #466)

- The user picks **the server first, then a project on that server**, then writes the mission.
- Projects belong to a server. The same repository cloned on two servers is two projects.
- The server picker lists This computer and the other servers with their status. With organizations, servers are grouped under **Local** (This computer and paired servers not linked to an organization) and each organization's name. Offline and incompatible servers are listed but cannot be picked. With only This computer, the picker is hidden.
- When the picked server belongs to an organization, the composer names it and states that a new mission there is visible only to its creator.
- The project picker lists only the picked server's projects. Changing the server clears a project that isn't on it and picks that server's last-used project.
- The composer opens on the last server and project used, or on This computer if that server is no longer connected. Losing access while writing keeps the text and never moves the mission to another server by itself.
- On a remote server, adding a project clones it there. No path from the client machine is offered.
- Model, effort and agent pickers show what the picked server offers.
- **A mission never moves between servers.** It runs on the picked server for its whole life. Its header shows that server's name when it isn't This computer.

### Continuing a local mission on a server (#467)

Shared missions run on servers, and a mission never moves between servers. To carry work started on This computer to a server (to share it or let it keep running with the computer off), a mission on This computer offers **Continue on a server…**.

- The person picks a connected server and the matching project, found by its Git remote. If the server does not have the project, the app offers to clone it when the person may add projects there, and otherwise tells them to ask the server's owner.
- Before anything leaves the computer, the app shows what will be sent (commits, uncommitted changes that will be committed, and an editable summary that starts the new mission) and what stays behind (the full conversation, the agent's session, attachments, terminals, and ignored files such as `.env`).
- Nothing is committed or pushed before confirmation. Once confirmed, Chef commits if needed, pushes the branch, and starts a **new**, private mission on the server from that branch.
- The original mission stays as it is, and each mission links to the other.
- The action is unavailable, with the reason, while the mission is running, when the project has no Git remote, or when no server is connected. Going from a server back to This computer is out of scope.

## 8. Organizations, server access and shared missions

Organizations let people share servers and missions with each other. They are optional: a client with no organization uses **Local** (This computer and its paired servers) as before.

### Organization host (#402, #434–#437, #463)

- **Users host the organization themselves.** The organization host is its own program, `chef-organization`, with its own tarball and Docker image. It is not a mode of `chef-daemon`, though both can run on the same machine. One host holds one organization.
- **People, roles and invites**: the host holds members, their roles (`admin` or `member`) and invites. The first person joins with the host's one-time setup code and becomes its admin. After that, joining needs an invite. An invite works once and expires after 7 days; an admin can revoke it earlier or invite the same email again.
- **Sign-in**: the host first offers email and password, and GitHub. A GitHub account is bound to a member when they join or while they are signed in, never matched by email; joining with GitHub needs the invited email among the account's verified emails. OIDC, Google and Apple come later.
- **Carried over from the daemon's accounts**: #402 keeps these rules from #347 and PR #304 for the organization host: at least one admin, no self-removal, scrypt password hashes, and session or device tokens bound to a person and revoked when that person is removed.
- **Dropped from PR #304**: the switcher, its sign-in and sign-up screens, the full-window offline screen and Settings → Users.

### Zero, one or several organizations (#463)

- A person can be in **zero, one or several organizations** at once. Each host holds one organization, so being in several means signing in to several hosts, each with its own account and role.
- There is no active organization and no switcher. Every request and action names its organization.
- The app stores a list of memberships keyed by organization id, each with its own sealed session token. Joining an organization already joined signs in to the existing entry instead of adding a second.
- With **zero organizations**, **Settings → Organizations** explains what one is and offers **Join an organization**; the app makes no request to any organization host, and **Local** works unchanged (Local is not listed as an organization).
- **Settings → Organizations** lists every organization the person joined, with its name, role and status. Opening one shows its members, invites and servers. Admins invite people, change roles, remove members and manage server access according to their role in that organization; members see read-only lists. It never lists paired devices, and Settings → Servers never lists people.
- When one organization is unreachable, ends the session or removes the person, the others and Local keep working. Signing out of one leaves the others signed in.

### Servers on the organization host and access per server (#464)

Earlier drafts (#434, #436) stored nothing about servers on the host. #302 and #464 reverse that decision:

- A server's owner links the server to **one organization at a time**. Linking also registers the server's id, name and address on the organization host. A server whose address cannot be reached by others (such as a loopback address) cannot be registered.
- The owner chooses who can use the server: named members, or everyone in the organization. **Nobody is picked by default.**
- **Access is granted per server**, not per project. Projects that need different access go on different servers. There are no containers.
- The organization host lists linked servers (names, addresses and grants — never paired devices) so members can discover them without pairing. The host still never sees missions and never relays traffic: members connect directly to each server at its own address.
- The person who registered a server, and the organization's admins, can change who uses it. Only the person who registered it can change its address.
- Unlinking a server removes it from the list and disconnects members at once. An admin can also remove a server its owner can no longer reach.
- If linking succeeds and registration fails, or the reverse, the app shows it and lets the owner retry.

### Trust model

- **Being able to use a server means being trusted with it.** Agents run as the server's OS user, and the daemon's local socket grants `admin`, so anyone who can prompt on a server could read its files, use its credentials and get around Chef's own limits.
- Before sharing a server, the app warns the owner clearly, with a stronger warning for This computer.
- The README warns operators against running the organization host under the same OS account as a server members use, because an agent running there could read the organization host's signing key.

### Offline token verification (#402, #464, #465)

- Linking stores the organization's public key and the owner's member id on the server.
- The organization host issues member tokens that live **15 minutes**, signed with its private key and naming **one server** (so one server's owner cannot replay a token elsewhere). It issues a token only for a server the member has access to, and refuses unknown servers.
- The server verifies tokens offline with no copy of the member list, so it keeps accepting members while the organization host is down.
- Clients renew member tokens before expiry without dropping their connection (#465, #466). When the organization host is down, connected servers keep working until the current token expires.
- Removing access or removing a member stops new tokens at once; existing access ends when the current token expires (within 15 minutes), and the app says so. There is no faster revocation path for now. Unlinking disconnects members immediately.

```text
          sign in, list servers, get a 15-minute
             member token scoped to one server
   member ◄─────────────────────────────────────► organization host (chef-organization)
     │                                                    │
     │ member token,                                      │ public key,
     │ directly to the server                             │ stored when the owner links
     ▼                                                    ▼
   server (chef-daemon): checks token offline, filters missions per person
```

### What "private" guarantees and daemon filtering (#465)

- Each connection carries one actor — the owner, or a member with verified id and name — taken from the connection, never from the command.
- Every mission records its creator. Missions created before linking belong to the owner and stay private.
- Until shared, a mission is visible only to its creator (and the server's owner, who sees every mission). **Private means hidden in Chef, not secret** from other people who can run agents on that server: filtering prevents mistakes and organizes work, while the security boundary is who can use the server.
- Every command has a member rule, **denied by default** (a missing rule fails the type check). Commands on a mission also check access to that mission.
- Snapshots, command replies, thread events, search, mentions and attachments are filtered per person. An agent running for a member cannot use Chef's tools to read or start missions that member cannot see.
- A mission a member starts always gets its own worktree and keeps running after they disconnect.
- Messages, approvals, answers, stops, rewinds and owner-agent changes record their actor, and the agent is told who wrote each prompt.
- Drafts and read state belong to one person.
- Members cannot use terminals, settings, accounts, devices, MCP servers, skills, extensions, agent memory or agent chats, cannot add projects, and cannot turn approvals off (YOLO) or choose "always allow" (which applies to the whole repository).

### Accounts and credentials (#465, #468)

- **Runs use the accounts connected to the server by default**, which are the organization's (replacing the earlier decision that members' own credentials were used by default).
- Optionally, a member can connect their own **personal model account** on a server they can use, remove it, and choose it for missions they start there (#468). Before connecting it, the app warns that others who run agents on that server, and its owner, could read it.
- A personal account can only be chosen by the person who connected it and never appears to others. A run never falls back to another person's account; if a personal account fails, the run stops and says so. When someone else's message steers a run, the run stays on the account it started with. A new run started by someone else in a shared mission never uses that personal account. The mission shows which account a run used.
- Losing access to the server deletes the member's personal accounts there once the server knows (how it learns is an [open question](#11-open-questions)), and the app tells the person to revoke the credential themselves.
- Personal Git and forge accounts are out of scope: Git work uses the server's account and names the member who asked for it.

### Sharing a mission (#303)

- From a mission on an organization's server, **Share** picks named people who can use that server, or everyone who can use that server (which includes people given access later). Sharing never grants access to a server.
- Sharing gives **write access**. Read-only access is deferred until someone cannot run agents on that server.
- Everyone in the mission sees the same thread live with the name of who wrote or did each thing. They can prompt (a message sent during a run steers it or waits its turn, losing nothing), stop, approve (the first answer wins and everyone else sees who answered), answer questions, change the owner agent (members post like collaborating agents and posting never makes anyone the owner), and use the Changes and pull request panes.
- People in the mission can share it with others who can use the server. Only the creator and the server's owner can remove someone, make the mission private again, or delete it. Someone removed loses access immediately: the mission leaves their list and they receive none of its events.
- **Copy link** opens the mission for people who already have access and grants nothing by itself. Opened without access, it says what is missing and who to ask without revealing the mission's title or content.
- Read state, drafts and open panes are per person. Missions no longer have a layout stored on the daemon, so there is nothing to merge.
- Terminals stay with the server's owner.
- Out of scope: presence and typing indicators, notifications, and sharing with people outside the organization.

## 9. Phone app

**The phone app comes first** before a web app (#351). A web page needs HTTPS and an allowed origin on every server, extra setup to reach several servers, and would keep tokens in `localStorage`.

- **Paired servers (#351)**: a person pairs their phone directly with each of their servers (QR code, link or code), sees all missions in one list with their server's name, catches up after backgrounding without missing events, prompts, stops, approves or denies, answers an agent's questions, and starts missions by picking a server then a project. An offline server does not block the others.
- **Organizations on the phone (#469)**: a person joins or signs in to several organizations with email and password (from an invite link or sign-in). Servers they can use appear without pairing, and their missions join the same list. Session tokens stay in the Keychain or Keystore, access is renewed while open and when returning to the foreground, losing one organization does not affect the others or paired servers, and actions the member cannot take are not offered.
- **Out of scope at first**: a web app, push notifications, terminals, diffs, settings, agent configuration, GitHub sign-in on the phone (its callback targets a port on the same computer), and managing members, invites or server access on the phone.

## 10. What happens to RFC 0001

### Still holds

| RFC 0001                    | What holds                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §3.1, sovereign daemons     | Each daemon is the only authority on its data. The client aggregates; there is no hub and no replication between servers (NG1).                                                                                                                                                                                                      |
| §5.1, `hello`               | The first message of every TCP connection. It returns the protocol and daemon versions, `environmentId`, the machine, `capabilities`, `managed` and the connection's scopes.                                                                                                                                                         |
| §4 recommendation 3, scopes | The scope belongs to the command, and the daemon checks it before the handler runs. Organizations add a default-deny member rule and per-mission access check on top.                                                                                                                                                                |
| §4, threat model            | Anyone who reaches the port with a valid credential can run code as the server's OS user, so access is guarded like SSH. Device tokens, single-use pairing secrets, short WebSocket tickets, `Origin` checks and rate limits stay. A long-lived token never travels in a URL.                                                        |
| §5, reconnection and replay | Events are stored before they are published, and are numbered. After a reconnection the client reads what it missed from its last sequence number, for threads and terminals. A live event is never the source of truth. `packages/client-runtime` reconnects with a jittered, capped backoff that resets after a stable connection. |
| §6, credentials (NG3)       | The server's (organization's) accounts stay on that server and are not synchronized, and runs use them by default. A member may optionally connect a personal model account on a server they can use (#468); Git and forge credentials stay on the server.                                                                           |
| NG5, no relay               | No relay hosted by Chef.                                                                                                                                                                                                                                                                                                             |

### Dropped or replaced

| RFC 0001                                                 | Now                                                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SSH-managed environments (G7, §4 recommendation 1, §7.2) | Dropped. The user installs the daemon and adds the server by address and pairing code.                                                                                          |
| NG4, no multi-user                                       | Replaced by organizations and access per server. A server still has one owner; people live in organizations.                                                                    |
| Several routes per environment (§4 recommendation 2)     | One address per server.                                                                                                                                                         |
| Automatic choice of environment (§3.3)                   | The user picks the server in the composer.                                                                                                                                      |
| Sidebar grouped by environment (step 8)                  | One list; a remote mission shows its server's name.                                                                                                                             |
| "Continue on…" copying thread state and context          | Replaced by **Continue on a server…** (#467), which pushes the branch and starts a new linked mission on the server without moving the original or copying the full transcript. |
| A system Node.js on the host (§7.2)                      | Node.js is bundled.                                                                                                                                                             |
| Docker as a secondary, later target (§7.8)               | A supported way to run a server.                                                                                                                                                |
| Update over SSH, optional `self-update` (§7.7, step 19)  | Run the install script again, or pull a new image.                                                                                                                              |
| Claude Agent SDK, Claude sign-in and session storage     | No longer applies. Chef doesn't use the Claude Agent SDK.                                                                                                                       |

### Not decided by these issues

RFC 0001 also proposed work that #302 and its sub-issues neither adopt nor reject: client-side drafts, per-client subscriptions, a persistent activity feed with ntfy notifications, a daemon-served folder browser, a terminal without a mission, terminal output retention, and keeping a machine awake during a run. This RFC doesn't carry them forward as decisions. Each needs its own issue.

### Effect on RFC 0003

[RFC 0003, mobile app](./0003-mobile.md) builds on RFC 0001. Read its references to `hello`, scopes, pairing and `client-runtime` against this RFC, and its "environments" as servers. The parts that rely on several routes, automatic choice, or the undecided work above have no settled basis. [#351](https://github.com/suiramdev/chef/issues/351) and [#469](https://github.com/suiramdev/chef/issues/469) decide what the phone app covers.

## 11. Open questions

These belong to the issues named here, and answers are recorded there first.

**Servers** (#302, #346)

1. Where are the tarballs, install script and Docker image published while the repository is private?

**Personal model accounts** (#468)

2. How does a server learn that a member lost access (so it can delete their personal model accounts there), since it checks tokens without calling the organization host?

**Phone app** (#351)

3. How is the app distributed: TestFlight, app stores, or a development build at first?

## 12. Later work

- Routines that run on an always-on server while no client is connected: [#353](https://github.com/suiramdev/chef/issues/353).
- A web app, after the phone app (#351).
- Read-only access to missions, shared organization agents, and OIDC, Google and Apple sign-in (#402, #303).
- A server picker in server-owned Settings pages (#403).
