// A read-only run's secret masks are found again at launch below the
// directories it walks (its maskRoots); a build's, and a read-only run
// that names none, below the project and its extra roots.
import { expect, it } from "vitest";
import { projectScriptDeclaration } from "./mcp.js";

const base = {
  label: "r",
  projectDir: "/p",
  command: "sh",
  args: ["-c", "true"],
};

it("checks a read-only run's masks again below what it walks", () => {
  expect(
    projectScriptDeclaration({
      ...base,
      readOnlyProject: true,
      maskRoots: ["/p/sub"],
      extraReadRoots: ["/o"],
    }).maskRoots,
  ).toEqual(["/p/sub"]);
  expect(
    projectScriptDeclaration({
      ...base,
      readOnlyProject: true,
      masks: ["/p/.env"],
      extraReadRoots: ["/o"],
    }).maskRoots,
  ).toEqual(["/p", "/o"]);
  // A run that walks nothing reads only what it names: nothing to find again.
  expect(projectScriptDeclaration({ ...base, readOnlyProject: true }).maskRoots).toBeUndefined();
  // A build ignores a read-only scope: its masks are the project's.
  expect(
    projectScriptDeclaration({ ...base, maskRoots: ["/p/sub"], build: { masks: [] } }).maskRoots,
  ).toEqual(["/p"]);
});
