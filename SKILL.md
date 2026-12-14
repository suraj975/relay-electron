---
name: install-relay-electron
description: Clone, test and package the Relay Desktop Electron session monitor for macOS, Windows or Linux. Use for the cross-platform preview, separate from native Relay for macOS.
---

# Install Relay Desktop

Check Git and Node.js 22.12+ with npm. Use Node 24 when available. Use a new working folder or reuse a clean checkout of https://github.com/suraj975/relay-electron.git. Preserve user edits and existing installations.

```sh
git clone --branch feature/windows-integrations https://github.com/suraj975/relay-electron.git
cd relay-electron
git branch --show-current
npm ci
npm test
npm run smoke
npm run package
```

Skip cloning when already in the intended checkout. Confirm the branch is `feature/windows-integrations` before installing. On Windows, use `npm.cmd` if PowerShell blocks the npm script. For development work follow [WINDOWS_HANDOFF.md](WINDOWS_HANDOFF.md) after setup.

The smoke test opens a short-lived window populated by fixtures. If the host has no graphical session, run the unit tests and package build, then report that GUI behavior was unverified. Packaging replaces the prior output under `dist` for that platform. Preserve any user-modified build there first.

On Windows, quit the previous tray copy before packaging. Run the packaged executable with `--smoke` before launching it normally. Expect a tray icon and dock on first launch. Check a running Codex thread against its title and hover preview, including after auto-hide. When checking session links, distinguish the ID sent to the provider from the conversation actually displayed.

Locate the matching native output under `dist`. On a Mac verify the local signature with `codesign --verify --deep --strict` on RelayDesktop.app, then install in a writable Applications folder. On Windows or Linux copy the entire output folder to the user’s preferred application directory and launch RelayDesktop.exe or RelayDesktop. Avoid overwriting an existing installation or changing system security settings. See [README.md](README.md) for OS-specific limitations.

Use `npm run demo` for fictional data. Live mode reads local session data and discovers supported Windows shells. Sign-in and answers remain in the original tools. Leave optional Windows permission routing disabled during ordinary setup. Only run the per-provider enable or disable commands in [README.md](README.md) with explicit user consent. Never print private session contents, callback payloads or keys. Report the build path, launch result and any tests skipped. See [WINDOWS_HANDOFF.md](WINDOWS_HANDOFF.md) for versions, isolated test results and outstanding provider checks.
