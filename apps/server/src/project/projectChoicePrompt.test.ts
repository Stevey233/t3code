import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { parseProjectChoice, type ProjectCandidate } from "./projectChoicePrompt.ts";

const project = (id: string): ProjectCandidate => ({
  id: ProjectId.make(id),
  title: id,
  folder: `/work/${id}`,
  includes: [],
  recentTitles: [],
});
const candidates = [project("chat"), project("photos"), project("site")];

describe("parseProjectChoice", () => {
  it.each([
    ["2", { confident: true, projectIds: ["photos"] }],
    ["? 3 1", { confident: false, projectIds: ["site", "chat"] }],
    ["？ 2", { confident: false, projectIds: ["photos"] }],
    ["我不确定，可能是 2。", { confident: false, projectIds: ["photos"] }],
    ["? 3", { confident: false, projectIds: ["site"] }],
    // Two numbers without the question mark are still not one answer.
    ["3, 2", { confident: false, projectIds: ["site", "photos"] }],
    ["9 1", { confident: true, projectIds: ["chat"] }],
    ["9", null],
    ["photos", null],
  ])("reads %j", (reply, expected) => {
    expect(parseProjectChoice(reply, candidates)).toEqual(expected);
  });
});
