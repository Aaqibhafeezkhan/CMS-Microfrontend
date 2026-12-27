# Security Policy

## Supported development line

The `main` branch is the actively maintained development line.

## Reporting a vulnerability

Do not publish exploitable details in a public issue or pull request. Send a private report to [githubaaqibhafeezkhan@gmail.com](mailto:githubaaqibhafeezkhan@gmail.com) with the subject **CMS Microfrontend security report**.

Include the affected component and commit, reproduction steps, and potential impact. Do not include real user credentials, private personal information, confidential editorial content, or browser profile data.

The project is maintained by an individual maintainer. Reports are reviewed on a best-effort basis; no fixed response-time or remediation SLA is promised.

## Security scope and limitations

This repository is a browser-side portfolio/reference implementation. Its authentication and role checks can be inspected or modified by a user who controls the browser. LocalStorage and IndexedDB are not trusted storage boundaries. Do not use real passwords, real personal data, production documents, or confidential content in the demo.

Reports may concern unsafe handling of imported content, browser storage, cross-microfrontend event payloads, dependency risks, or unintended data disclosure. A client-side role check must never be treated as authorization for a privileged backend operation.
