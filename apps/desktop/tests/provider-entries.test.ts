/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import {
  accountProviderEntries,
  choiceEntryId,
} from "../src/renderer/features/select-model/model/provider-entries";

const account = "00000000-0000-4000-8000-000000000001";

describe("the model picker entry of a chosen model", () => {
  test("is its own provider once the account's models list it", () => {
    const entries = accountProviderEntries(
      account,
      [{ id: "anthropic/claude-sonnet-4-5" }, { id: "openai/gpt-5" }],
      "anthropic/claude-sonnet-4-5",
    );

    expect(choiceEntryId({ agentAccountId: account, model: "openai/gpt-5" }, entries)).toBe(
      `${account}/openai`,
    );
  });

  test("is the account's only entry while its models haven't loaded", () => {
    const entries = accountProviderEntries(account, [], null);

    expect(choiceEntryId({ agentAccountId: account, model: "openai/gpt-5" }, entries)).toBe(
      account,
    );
  });

  test("keeps its own provider when other providers loaded without it", () => {
    const entries = accountProviderEntries(account, [{ id: "anthropic/claude-sonnet-4-5" }], null);

    expect(choiceEntryId({ agentAccountId: account, model: "openai/gpt-5" }, entries)).toBe(
      `${account}/openai`,
    );
  });

  test("the default model sits under the provider that carries it", () => {
    const entries = accountProviderEntries(
      account,
      [{ id: "anthropic/claude-sonnet-4-5" }, { id: "openai/gpt-5" }],
      "openai/gpt-5",
    );

    expect(choiceEntryId({ agentAccountId: account, model: null }, entries)).toBe(
      `${account}/openai`,
    );
  });
});
