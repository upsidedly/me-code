import { expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts";
import { botWorkers } from "./workerTree.ts";
const thread = (id: string, parent: string | null, relationship: "subagent" | "fork" | null) => ({
  id: ThreadId.make(id),
  lineage: {
    parentThreadId: parent === null ? null : ThreadId.make(parent),
    relationshipToParent: relationship,
  },
});
it("keeps targeted descendants while excluding forks, siblings and ancestors", () => {
  const threads = [
    thread("nested", "worker", "subagent"),
    thread("fork", "root", "fork"),
    thread("sibling", "ancestor", "subagent"),
    thread("root", "ancestor", "fork"),
    thread("worker", "root", "subagent"),
  ];
  expect(botWorkers(threads, ThreadId.make("root")).map((value) => value.id)).toEqual([
    "worker",
    "nested",
  ]);
});
