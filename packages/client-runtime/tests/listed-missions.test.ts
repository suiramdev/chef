import { expect, test } from "bun:test";

import { listedMissions } from "../src/listed-missions.ts";

const archivedAt = "2026-01-01T00:00:00.000Z";

test("lists live missions, leaving out archived ones and those of archived or unknown projects", () => {
  const listed = listedMissions({
    projects: [
      { id: "live", archivedAt: null },
      { id: "archived", archivedAt },
    ],
    missions: [
      { id: "in a project", projectId: "live", archivedAt: null },
      { id: "outside any project", projectId: null, archivedAt: null },
      { id: "archived itself", projectId: "live", archivedAt },
      { id: "in an archived project", projectId: "archived", archivedAt: null },
      { id: "in a deleted project", projectId: "gone", archivedAt: null },
    ],
  });

  expect(listed.map(({ id }) => id)).toEqual(["in a project", "outside any project"]);
});
