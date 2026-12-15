# Development instructions

Static GitHub Pages site (no build step). Data in `data/` is produced by the GitHub Actions workflows and the Python scripts in the repository root; the frontend is `index.html`, `referee-stats.html`, `css/` and `js/`. Bump the `?v=N` query of every changed CSS/JS file in the HTML pages that load it.

## Releases

- Work in a separate preview worktree and branch. Do not push, deploy or change production (`main`) until the owner has reviewed the preview and approved the release.
- Before a production deployment, create a rollback tag at the current `origin/main`.
- Do not change `data/` or the workflows as part of a frontend release unless that is the approved scope.

## Testing

Follow the testing strategy in [tests/README.md](tests/README.md#testing-strategy):

- Run targeted tests for the change during development (visual and smoke checks for colours, fonts and spacing; targeted desktop and mobile tests for layout; the relevant suites for functionality; calculation and data validation for statistics; comprehensive validation for data and the database pipeline).
- Do not run the entire regression suite after every adjustment. Run the full suite (`cd tests && npm test`) once on the final release candidate before a production release.
- Do not remove existing tests or weaken coverage without the owner's approval.
