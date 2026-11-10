/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Option } from "effect";

import {
  forgeProviderForHost,
  httpsUrl,
  parseForgeRemote,
  parseGitHubRemote,
  pullRequestForge,
} from "../src/forge/remote";

const remotes = [
  ["git@github.com:ada/engine.git", { hostname: "github.com", owner: "ada", name: "engine" }],
  ["https://github.com/ada/engine", { hostname: "github.com", owner: "ada", name: "engine" }],
  ["git@gitlab.com:x/y.git", { hostname: "gitlab.com", owner: "x", name: "y" }],
  ["https://gitlab.com/x/y.git", { hostname: "gitlab.com", owner: "x", name: "y" }],
  ["https://gitlab.example.org/x/y.git", { hostname: "gitlab.example.org", owner: "x", name: "y" }],
  ["ssh://git@host:2222/x/y.git", { hostname: "host", owner: "x", name: "y" }],
  [
    "git@gitlab.example.org:group/sub/y.git",
    { hostname: "gitlab.example.org", owner: "group/sub", name: "y" },
  ],
  [
    "https://GitLab.Example.org/group/sub/deeper/y.git/",
    { hostname: "gitlab.example.org", owner: "group/sub/deeper", name: "y" },
  ],
  [
    "git://code.example.org/team/tool.git",
    { hostname: "code.example.org", owner: "team", name: "tool" },
  ],
] as const;

test.each(remotes)("parseForgeRemote reads %s", (remote, expected) => {
  expect(Option.getOrNull(parseForgeRemote(remote))).toEqual(expected);
});

test.each(["", "/tmp/local/repo", "file:///tmp/repo.git", "https://github.com/onlyowner"])(
  "parseForgeRemote ignores %p",
  (remote) => {
    expect(Option.isNone(parseForgeRemote(remote))).toBe(true);
  },
);

test("parseGitHubRemote stays an alias", () => {
  expect(parseGitHubRemote).toBe(parseForgeRemote);
});

test.each([
  ["github.com", [], "github"],
  ["gitlab.com", [], "gitlab"],
  ["codeberg.org", [], "gitea"],
  ["gitlab.example.org", [], "gitlab"],
  ["code.gitlab.acme.io", [], "gitlab"],
  ["git.acme.io", ["git.acme.io"], "gitlab"],
  ["git.acme.io", [], null],
  ["mygitlab.example.org", [], null],
  ["example.gitlab", [], null],
  ["ghe.acme.io", [], null],
] as const)("forgeProviderForHost(%s, %p) is %p", (hostname, glabHosts, expected) => {
  expect(forgeProviderForHost(hostname, glabHosts)).toBe(expected);
});

test.each([
  ["github.com", null, "github"],
  ["ghe.acme.io", "github", "github"],
  ["ghe.acme.io", null, null],
  ["gitlab.com", null, "gitlab"],
  ["git.acme.io", "gitlab", "gitlab"],
  ["gitlab.acme.io", null, "gitlab"],
  ["codeberg.org", null, null],
  ["git.acme.io", "forgejo", null],
] as const)("pullRequestForge(%s, %p) is %p", (hostname, provider, expected) => {
  expect(pullRequestForge(hostname, provider)).toBe(expected);
});

test.each([
  [
    "https://git.company.com/gitlab/grp/proj.git",
    [["git.company.com", "gitlab"]],
    { hostname: "git.company.com", owner: "grp", name: "proj" },
  ],
  [
    "https://git.company.com/apps/gitlab/team/lib.git",
    [["git.company.com", "apps/gitlab"]],
    { hostname: "git.company.com", owner: "team", name: "lib" },
  ],
  [
    "git@git.company.com:gitlab/grp/proj.git",
    [["git.company.com", "/gitlab/"]],
    { hostname: "git.company.com", owner: "grp", name: "proj" },
  ],
  [
    "https://git.company.com/gitlab/grp/proj.git",
    [],
    { hostname: "git.company.com", owner: "gitlab/grp", name: "proj" },
  ],
] as const)("parseForgeRemote strips relative_url_root for %s", (remote, entries, expected) => {
  expect(Option.getOrNull(parseForgeRemote(remote, new Map(entries)))).toEqual(expected);
});

test("parseForgeRemote ignores a remote that is only the subfolder", () => {
  expect(
    Option.isNone(
      parseForgeRemote(
        "https://git.company.com/gitlab.git",
        new Map([["git.company.com", "gitlab"]]),
      ),
    ),
  ).toBe(true);
});

test.each([
  [
    "https://gitlab.example.org/group/app/-/merge_requests/1",
    "https://gitlab.example.org/group/app/-/merge_requests/1",
  ],
  [
    "http://127.0.0.1/group/app/-/merge_requests/1",
    "http://127.0.0.1/group/app/-/merge_requests/1",
  ],
  [
    "http://127.0.0.1:8929/root/chef-test/-/merge_requests/3",
    "http://127.0.0.1:8929/root/chef-test/-/merge_requests/3",
  ],
] as const)("httpsUrl keeps web link %s", (url, expected) => {
  expect(httpsUrl(url)).toBe(expected);
});

test.each([null, "", "not-a-url", "ftp://gitlab.example.org/x", "ssh://git@host/x"])(
  "httpsUrl rejects %p",
  (url) => {
    expect(httpsUrl(url)).toBeNull();
  },
);
