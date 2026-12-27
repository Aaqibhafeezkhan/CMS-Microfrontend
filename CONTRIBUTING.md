# Contributing to CMS Microfrontend Platform

Thanks for contributing. This repository is a portfolio/reference implementation of a multi-framework CMS composed from Angular, React, Svelte, and Vue microfrontends. Keep changes aligned with the existing module boundaries and shared browser contracts.

## Development requirements

Use Node.js 22.x for the root test suite. Install dependencies in the microfrontend you intend to work on, following its existing lockfile and peer-dependency requirements.

## Repository-level tests

From the repository root:

```bash
npm test
```

The Node test suite covers shared platform contracts and framework-independent behavior. It does not replace component, cross-tab, accessibility, or end-to-end tests.

## Build an individual microfrontend

From the target `cms-*` application directory:

```bash
npm ci --legacy-peer-deps
npm run build
```

Use the local README for each microfrontend to understand its dependencies, build output, and runtime entry point.

## Prepare the unified Vercel deployment

From the repository root:

```bash
node scripts/build-vercel.js
```

The script installs the four microfrontend applications and the root shell, builds each one, and prepares the combined deployment output. It may remove and recreate generated build directories; inspect the script before changing its behavior.

## Architecture and data boundaries

- Keep framework-specific implementation inside the relevant microfrontend.
- Use the shared platform contracts for cross-MFE events, storage, and module interactions. Update the contract documentation and tests when an event or payload changes.
- Preserve stable identifiers such as `articleId`, `commentId`, and `assetId`.
- Treat browser localStorage and IndexedDB as demo persistence, not a server-side database.
- Authentication and role checks run in the browser and are not a production security boundary.
- Do not use real user credentials, personal data, or confidential content in demo fixtures.
- Keep individual module build and deployment behavior consistent with the existing independent module setup.

## Contribution workflow

1. Search open issues and pull requests before starting work.
2. For an existing issue, describe the planned approach before making a substantial change.
3. Keep one issue and one focused pull request together. Use `Closes #<issue-number>` when the PR completes the issue.
4. Add or update regression tests for shared contracts, storage behavior, and module interactions affected by the change.
5. Update the root or microfrontend README when setup, routes, contracts, or deployment behavior changes.
6. Use a clear Conventional Commit subject and sign off every commit with `git commit -s`.
7. Complete the pull request template and report the commands you actually ran.

Do not include credentials, private workspace data, or unredacted browser storage in issues, fixtures, or pull requests.

## GitHub Actions

The repository includes one manual-only workflow at `.github/workflows/manual-build.yml`. Start it from the repository's Actions tab using **Run workflow**. It uses Node.js 22, runs the root `npm test` suite, executes `node scripts/build-vercel.js`, and uploads the prepared `cms-root-orchestration/dist` directory as a short-lived build artifact.

The workflow is triggered only by `workflow_dispatch`. It does not run on pushes, pull requests, schedules, or merges to `main`. It validates and prepares the unified Vercel output; it does not deploy to Vercel. Production deployment remains separate from this GitHub Actions workflow.

## Community policies

- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md)
- [Support](SUPPORT.md)
- [License](LICENSE)
