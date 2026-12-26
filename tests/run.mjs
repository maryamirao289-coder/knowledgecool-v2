import { suite } from "./edge.mjs";
const cases = [
  "../test_ui.mjs",
  "../test_workspace.mjs",
  "./catalog.mjs",
  "./learning.mjs",
  "./formulas.mjs",
  "./streaming.mjs",
  "./editing.mjs",
  "./merge.mjs",
  "./navigation.mjs",
  "./pages.mjs",
  "./study.mjs",
  "./organizing.mjs",
  "./views.mjs",
  "./backup.mjs",
  "./batch.mjs",
  "./batchReview.mjs",
  "./dashboard.mjs",
  "./models.mjs",
  "./branches.mjs",
  "./archives.mjs",
];
await suite(async () => {
  for (const file of cases) {
    console.log("\n" + file);
    await import(file);
  }
  console.log("\n" + cases.length + " isolated Edge suites passed.");
});
