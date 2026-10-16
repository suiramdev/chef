import type { ForgeProvider } from "@chef/domain";
import type { RepositorySource } from "@chef/protocol";

export interface RepositoryDraft {
  key: string;
  label: string;
  source: RepositorySource;
  provider: ForgeProvider | null;
  avatarUrl: string | null;
}
