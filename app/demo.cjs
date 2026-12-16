const samples = [
  [
    "Storefront",
    "Review the checkout layout",
    "Codex",
    "Needs you",
    "Which layout should I use?",
    ["Single page", "Two steps"],
  ],
  ["Atlas Mobile", "Build onboarding flow", "Claude Code", "Running"],
  ["Core API", "Validate response schemas", "Codex", "Running"],
  ["Storefront", "Run browser tests", "Terminal", "Running"],
  ["Atlas Mobile", "Sync icons", "Claude Code", "Failed"],
  ["Core API", "Rebuild search index", "Codex", "Finished"],
  ["Orbit", "Draft release notes", "Claude Code", "Idle"],
  ["Library", "Preview cover art", "Codex", "Idle"],
  ["Storefront", "Check contrast", "Claude Code", "Finished"],
];
module.exports = () => ({
  rows: samples.map(
    ([project, title, provider, status, question, choices], i) => ({
      id: "sample-" + i,
      project,
      title,
      provider,
      status,
      question,
      choices,
      preview:
        i === 1
          ? {
              label: "Running tests",
              steps: ["Updated auth middleware", "Added regression tests"],
              completed: 18,
              total: 24,
            }
          : i === 5
            ? {
                result: "Rebuilt the search index.",
                filesChanged: 3,
                testsPassed: 12,
              }
            : undefined,
      time: Date.now() - 60000 * (i + 1),
    }),
  ),
  warnings: [],
});
