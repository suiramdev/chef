import type { AgentAccount, AgentHarnessId } from "@chef/domain";

import type { AgentAccountStatusLoad } from "../../../shared/model";

const harnessNames: Readonly<Record<AgentHarnessId, string>> = {
  pi: "Pi",
};

export function harnessName(harnessId: AgentHarnessId) {
  return harnessNames[harnessId];
}

export function providerState(
  account: AgentAccount,
  load: AgentAccountStatusLoad | undefined,
  checked: boolean,
): { status?: string; disabled: boolean } {
  if (!account.enabled) return { status: "Disabled in Chef", disabled: true };
  if (!checked) return { disabled: false };
  if (!load || load.loading) return { status: "Checking", disabled: true };
  if (load.error) return { status: "Status unavailable", disabled: true };
  const status = load.status;

  if (!status?.available) return { status: "Unavailable", disabled: true };
  if (status.authentication === "required") return { status: "Sign-in required", disabled: false };

  if (status.authentication === "unknown")
    return { status: "Connection unverified", disabled: false };

  if (status.authKind === "api-key") return { status: "API billing", disabled: false };
  if (status.authKind === "other") return { disabled: false };

  return { status: "Billing unverified", disabled: false };
}
