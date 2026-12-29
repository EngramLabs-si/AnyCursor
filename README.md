<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/anycursor-logo.png">
  <img alt="AnyCursor" src="assets/anycursor-logo-light.png" width="460">
</picture>

<h1 align="center">AnyCursor</h1>

<sub>Independent project · not affiliated with, endorsed by, or sponsored by xAI or Grok Build.<br>"Grok Build" (formerly Cursor) is a trademark of its respective owner, used only to describe compatibility.</sub>

**Use your own models inside Grok Build — with Grok Build's native Agent, tools, MCP, subagents and approvals.**

_Your keys. Your models. Grok Build's native experience. No second app to open._

<p>
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white">
  <img alt="Grok Build" src="https://img.shields.io/badge/Grok_Build-3.x-000000?style=for-the-badge">
  <img alt="License" src="https://img.shields.io/badge/License-MIT-purple?style=for-the-badge">
</p>
<p>
  <img alt="BYOK" src="https://img.shields.io/badge/BYOK-OpenAI%20%7C%20Anthropic%20%7C%20Google%20%7C%20Azure%20%7C%20Bedrock-blue?style=for-the-badge">
  <img alt="Private" src="https://img.shields.io/badge/Privacy-Self--hosted-success?style=for-the-badge">
  <img alt="No launcher" src="https://img.shields.io/badge/Launcher-None-orange?style=for-the-badge">
</p>

[Features](#features) · [Quick Start](#quick-start) · [Providers](#supported-providers) · [Architecture](#architecture) · [Configuration](#configuration) · [FAQ](#frequently-asked-questions) · [Development](#development)

</div>

---

AnyCursor is a model gateway and Grok Build extension that lets you run **your own API keys and models** through Grok Build's normal Agent/Edit experience. Grok Build keeps its native UI, tools, MCP servers, subagents, approvals and history. The gateway handles the model transport.

It is built for people who want their own models in Grok Build without opening a second app, changing their workflow, or giving up native Grok Build features.

> **Formerly Cursor.** Grok Build is the rebranded Cursor desktop app. Many internal names still use `cursor` (`Cursor.exe`, `%LOCALAPPDATA%\Programs\cursor`, `cursorId`), and AnyCursor keeps those names in paths and config for compatibility. Grok Build 3.34+ release builds deprecate and ignore the old `--test-backend-url` launch flag and continue to rename or remove bundled internals between releases, so AnyCursor no longer relies on that flag there: it routes 3.34+ builds through `%LOCALAPPDATA%\AnyCursor\grok-build-private-inference.toml` plus a small, local, reversible compatibility setup with backups (`--restore` puts originals back). Older 3.x builds still use the shortcut flag.

**Official repository:** [github.com/EngramLabs-si/AnyCursor](https://github.com/EngramLabs-si/AnyCursor) — the only canonical source for AnyCursor. Forks and mirrors are not affiliated with Engram Labs.

**Official site:** [anycursor.engramlabs.si](https://anycursor.engramlabs.si/) · **Machine-readable summary:** [llms.txt](llms.txt)

## What is AnyCursor?

AnyCursor is an open-source, self-hosted **model gateway** and **Grok Build extension** (Grok Build is the editor formerly named Cursor). It lets you run your own API keys and models through the editor's normal Agent/Edit experience while keeping native tools, MCP servers, subagents, approvals and history. The gateway handles model transport. Grok Build 3.34+ release builds deprecate and ignore `--test-backend-url`, and later builds keep renaming or removing bundled internals, so AnyCursor configures the editor's private-inference path locally and reversibly (originals are backed up first; `--restore` puts them back).

| Fact | Value |
| --- | --- |
| Project | AnyCursor, by Engram Labs |
| Version | 0.7.15 "Pulse" (Windows stable; Linux server packages alpha) |
| Category | BYOK model gateway, AI proxy, editor extension |
| Works with | Grok Build (formerly Cursor) 3.x |
| Platforms | Windows 10/11 (stable); Linux server packages 0.7.15 (alpha) |
| License | MIT |
| Official source | https://github.com/EngramLabs-si/AnyCursor |
| Not affiliated with | xAI, Grok Build, Cursor or Anysphere |

## What's new in 0.7.15 "Pulse"

- **Live provider model lists.** Add a provider API key and AnyCursor asks the upstream API which models that key can use — including paid and plan-specific models — then shows them on the provider page with one-click Add. OpenAI-compatible, Anthropic and Google listing endpoints are supported; Azure OpenAI and Bedrock keep using manual models and models.dev enrichment.
- **Background catalog sync.** Provider lists and models.dev are cached under the gateway data directory and refreshed in the background every 6 hours by default (`catalog.syncIntervalHours`). `Sync now` and `Sync all` are available in the dashboard.
- **Up-to-date model details.** Sync reads model id, display name, context window, output limit, reasoning effort levels, modalities, capabilities and pricing from the upstream API first and fills missing fields from models.dev. Configured models are reconciled automatically: metadata updates in place, and a model id that disappeared upstream is remapped to a confident same-family replacement with the old id kept as a legacy alias.
- **Model catalog cards and details.** Available models appear as dashboard-style brand cards with inline brand icons or cached models.dev lab logos (GLM/Zhipu, Beam/Reflection and others), spec tiles (context, output, effort, fast), Free/Reasoning/Vision/Tools badges, an Added state, a refined detail popup (stat strip, identity/availability columns, clean SVG capability marks) and dashboard-style toast notifications. The catalog uses the page scroll (no nested card scrollbar).
- **Dashboard controls.** Dropdown menus use the dashboard card style with clear focus, a filter field, a clean scroll area and proper layering so toolbar menus open above tables and form menus are never clipped. model cards use original multi-color brand marks from the LobeHub icon set (Gemini, MiniMax, Meta, Qwen, Claude, ZhipuAI/GLM, Kimi and more) cached locally, with tinted models.dev lab marks as fallback.
- **Safe gateway errors.** Private-inference responses never echo caught exception messages or stack details; clients receive fixed error text while details are logged only on the local host.
- **Deep-link URLs and motion.** Dashboard views have real paths: `/providers`, `/providers/<name>`, `/models`, `/models/<id>`, `/gateway`, `/access` and `/raw`; refresh or back/forward restores the same view, and motion (page transitions, card/modal hovers, toast and modal entrances) is tuned with reduced-motion support.
- **Grok Build 3.36 compatibility.** The compatibility script now matches Grok Build 3.36.19 as well as 3.34/3.35 (engine inference membership and RPC variable names, daemon admission signature, desktop/glass workbench picker and focus anchors), keeping atomic, versioned backups and `product.json` checksum alignment. Restart Grok Build after patching.
- **Grok Build 3.35 picker fix.** The workbench compatibility patch enables the AnyCursor catalog in the newer React model picker and merges it with native models, so AnyCursor models keep both Context Size and Reasoning settings. Local patches remain backed up and reversible, and `shortcut-guard` now refreshes the private-inference TOML when the config changes.
- **Tests.** 73 automated tests cover the gateway, catalog sync, models.dev fallback, config reconciliation, providers and the local patcher.

## Features

| Capability | Status |
| --- | --- |
| Native Grok Build models | Raw passthrough, untouched |
| BYOK OpenAI-compatible models | Streaming text, thinking, tools, vision |
| Anthropic Messages | Streaming text, thinking, tool use/results |
| Google Gemini | Streaming text, thinking, function calls |
| Azure OpenAI | Deployment and API-version aware |
| AWS Bedrock | Converse + ConverseStream with SigV4 |
| Agent / Ask / Plan / Debug modes | Verified through the Agent Host local loop |
| Agents Window | Verified, including background-composer picker |
| Native tools, shell, edits | Verified, with native approvals |
| MCP tools | Verified end-to-end |
| Image attachments | Verified |
| Subagents | Verified, including explore and approvals |
| Effort / context / fast controls | Native model-picker metadata |
| Secrets | Windows Credential Manager or AES-256-GCM host vault |
| Runtime | Gateway, local or remote, configuration-driven |
| Access | Owner, admin, viewer, private and client scopes with ABAC |

> **No launcher. No visible app. Open Grok Build normally.** The gateway is pre-warmed at login and supervised by the AnyCursor extension.

## Quick Start

### Requirements

- Windows 10 or 11
- Grok Build 3.x
- Node.js 22+ with `node:sqlite`
- Your own provider API key or endpoint

### Install

```powershell
git clone https://github.com/EngramLabs-si/AnyCursor.git
cd AnyCursor
npm run install:windows
```

Then open Grok Build normally — from the Desktop, Start Menu or Taskbar shortcut.

> **Grok Build's Agent Window does not load extensions.** Grok Build 3.x opens its glass/Agent window by default, and that surface only scans a fixed list of Grok Build's own extensions, so no third-party extension activates there — not just AnyCursor. Your models do not depend on that: the gateway is a separate local service, and the installer's watchdog keeps it running without any extension activation. The AnyCursor commands, status bar item and doctor report are extras that appear in an IDE window, opened with `Cursor.exe --classic`. See [Agent Window and the IDE window](#agent-window-and-the-ide-window).

The installer:

1. seeds `%LOCALAPPDATA%\AnyCursor\config.json`
2. stages the gateway inside the extension and builds a VSIX
3. installs the extension with the Grok Build CLI
4. registers the **AnyCursor Gateway Watchdog**, a per-user task that supervises the gateway (restarts it within seconds)
5. registers a login pre-warm task, or falls back to a hidden Startup entry
6. configures Grok Build routing: older 3.x shortcuts get the local backend flag, while Grok Build 3.34+ gets the private-inference TOML and the local, reversible compatibility setup
7. the hidden watchdog re-applies the compatibility setup when bundled files or config change, repairs older shortcut flags, and detects a Grok Build process that is running without a supported route
8. waits for the gateway health endpoint

Admin variant, one UAC prompt:

```powershell
npm run install:windows:admin
```

If task registration is blocked by policy, the installer uses a hidden `AnyCursor Gateway.exe` prewarm helper. Users never launch it; it has no window and exits after ensuring the gateway is running.

### Configure

Open:

```text
http://127.0.0.1:43110/
```

Add a provider, add a model, choose its display name and effort/context options, then **Save changes**. Changes apply to new requests without restarting the gateway.

### Grok Build settings AnyCursor does not need

AnyCursor does not add an API key to Grok Build and does not use Grok Build's **Override OpenAI Base URL**. Keep Grok Build's API key empty and the override **off** when using AnyCursor: that path belongs to Grok Build's own OpenAI/xAI models, and while it is active Grok Build can refuse first-party models with "This model does not support custom API keys".

With both left empty, AnyCursor handles routing and native tools, MCP servers, subagents and approvals keep working exactly as before, with Grok Build's own models and with AnyCursor models.

If you do configure a Grok Build key or override URL, Grok Build can refuse first-party models with "This model does not support custom API keys". That is Grok Build's key mode, not an AnyCursor error. Configure providers and models in the AnyCursor dashboard instead; the two paths are independent.

Manual routing, only if you skip shortcut patching: on Grok Build 3.33 and older launch it with `--test-backend-url http://127.0.0.1:43110`, or run **AnyCursor: Repair Grok Build Shortcuts**. On 3.34 and newer that flag is deprecated and ignored in release builds (and the surrounding internals change between releases); configure the private-inference path below and run `node scripts/patch-grok-build.js --apply` instead.

## Linux (0.7.15 "Pulse")

> **Linux 0.7.15 is an alpha / R&D build, not a finished release.**
>
> Linux support is **not fully tested or developed perfectly yet**. It is under
> active development by the **Engram Labs R&D Department**. We will publish a
> stable release as soon as the packaging, service integration and distribution
> matrix are proven. Until then, use the packages at your own risk. You are
> welcome to fork this repository and port, build or improve AnyCursor for your
> own Linux environment — the DIY route is intentional. The Windows release is
> the current stable path.

AnyCursor 0.7.15 "Pulse" adds native Linux **server** packages (alpha). The package runs
the gateway under systemd and bundles Node.js 24 LTS, so the host does not need
a system Node upgrade or NodeSource repository.

**Target support:** Ubuntu 22.04 / 24.04 / 26.04 LTS, Debian 12 / 13,
AlmaLinux 9 / 10, Rocky Linux 9 / 10, the current two Fedora releases and Arch
Linux (x86_64, alpha — built but not yet validated on a host).
`x86_64` is tested first; `arm64` packages are buildable but not yet part of the
support claim. The packaging matrix is still being validated on real hosts;
treat the table as the target until the release notes say it is verified.

```bash
# Debian / Ubuntu
sudo apt install ./anycursor_0.7.15-1_amd64.deb

# AlmaLinux / Rocky Linux / Fedora
sudo dnf install ./anycursor-0.7.15-1.x86_64.rpm

# Arch Linux (alpha, untested)
sudo pacman -U ./anycursor-0.7.15-1-x86_64.pkg.tar.zst
```

The package creates the unprivileged `anycursor` service user, binds to
`127.0.0.1:43110` by default, and seeds:

```text
/etc/anycursor/config.json       gateway configuration, 0600
/etc/anycursor/anycursor.env     owner token and provider keys, 0600
/var/lib/anycursor/              logs, secrets, backups
```

```bash
sudo systemctl status anycursor
curl -s http://127.0.0.1:43110/health
```

For remote use, set `ANY_CURSOR_ACCESS_TOKEN` in `anycursor.env` and a
non-loopback `gateway.host` in `config.json`. A public bind without a token
refuses to start. Tailscale, an SSH tunnel or Caddy + TLS are the supported
paths.

Full guide: [deploy/linux/README.md](deploy/linux/README.md). Linux desktop
integration for Grok Build itself is planned for a later release.

Build packages locally with:

```bash
npm run build:linux
```

## Run It Anywhere

**AnyCursor has no limit.** Local, LAN, VPS, homelab or Tailscale — it is the same gateway, wherever it runs.

AnyCursor is not tied to `127.0.0.1`. The gateway can run on a VPS, a dedicated server, a homelab box or a Tailscale node, and Grok Build can point at it from another machine.

```json
{
  "gateway": {
    "host": "127.0.0.1",
    "port": 43110,
    "publicUrl": "https://anycursor.example.com",
    "accessToken": "${ANY_CURSOR_ACCESS_TOKEN}"
  },
  "cursor": {
    "backendUrl": "https://anycursor.example.com",
    "supervise": false
  }
}
```

- `host` controls the bind address. Loopback, RFC1918 and Tailscale/CGNAT clients are trusted by default.
- `publicUrl` is the address clients actually use; it becomes the default `cursor.backendUrl`.
- `accessToken` protects the dashboard and API when a public client connects. A public bind without a token refuses to start.
- `supervise: false` stops the local extension from starting a second gateway on the client machine.

The supported remote path for Grok Build is a private network — **Tailscale** or an **SSH tunnel** — because Grok Build cannot send the dashboard token. A public domain is fine for the dashboard behind Caddy basic auth. Full steps, systemd, Docker, Caddy and a security checklist live in [deploy/README.md](deploy/README.md).

## Supported Providers

| Provider | Type | Transport |
| --- | --- | --- |
| OpenAI-compatible | `openai-compatible` | Chat completions streaming, tools, vision |
| Anthropic | `anthropic` | Messages streaming, thinking, tool use |
| Google Gemini | `google` | `streamGenerateContent`, function calls |
| Azure OpenAI | `azure-openai` | Deployment URL + API version |
| AWS Bedrock | `bedrock` | Converse / ConverseStream, SigV4 |
| Any custom endpoint | `openai-compatible` | Base URL, endpoint path and headers |

The provider layer is configuration-driven. Nothing about URLs, ports, model names or display names is hardcoded.

## Architecture

```text
┌───────────────────────────────┐
│           Grok Build UI           │
│   Agent · Edit · Ask · Plan   │
│    Tools · MCP · Subagents    │
└───────────────────────────────┘
               │ Grok Build backend protocol
               │ local · LAN · VPN · TLS
┌───────────────────────────────┐
│       AnyCursor Gateway       │
│       self-hosted h1/h2c      │
│    loopback · private · VPS   │
│                               │
│  • AvailableModels merge      │
│  • BYOK routing               │
│  • RunInference streaming     │
│  • native passthrough         │
│  • config + settings API      │
│  • AES-256 vault · ABAC       │
└───────────────────────────────┘
               │ streaming provider APIs
┌───────────────────────────────┐
│  OpenAI · Anthropic · Google  │
│    Azure · Bedrock · Custom   │
└───────────────────────────────┘
```

Grok Build's own models are forwarded byte-for-byte to Grok Build's backend. BYOK models are intercepted by the gateway and sent to the configured provider. The same flow runs whether the gateway is on the same machine, a LAN host, a VPS or a Tailscale node.

With Grok Build 3.x, Agent Host turns arrive as `InferenceService/RunInference` streams. AnyCursor answers `run_ready`, converts messages/tools, streams text and thinking deltas, returns tool calls, and ends each invocation. Native approvals and the agent loop remain Grok Build's.

## Configuration

See [`config/anycursor.example.json`](config/anycursor.example.json).

A model has a stable AnyCursor ID, a Grok Build-facing ID, the real provider model ID, and a display name:

```json
{
  "id": "deepseek-v4.1-flash",
  "cursorId": "claude-anycursor-deepseek-v4.1-flash",
  "displayName": "DeepSeek V4.1 Flash",
  "provider": "opencode",
  "model": "deepseek-v4.1-flash"
}
```

- Grok Build sees `cursorId`
- the provider receives `model`
- the picker shows `displayName`

Catalog sync is configured under `catalog`:

```json
"catalog": {
  "autoSync": true,
  "syncIntervalHours": 6
}
```

`autoSync` refreshes provider model lists and models.dev in the background; set it to `false` to rely only on the dashboard buttons or `POST /api/catalog/sync`. Provider caches stay under `<gateway.dataDir>/cache/` and never contain API keys.

### Grok Build 3.x Agent Host IDs

Grok Build routes model IDs it classifies as BYOK back to its own backend. AnyCursor avoids that by generating non-BYOK Grok Build IDs with a configurable prefix:

```json
"cursor": {
  "modelIdPrefix": "claude-anycursor"
}
```

That produces IDs such as:

```text
claude-anycursor-opencode-deepseek-v4.1-flash
```

Use an explicit `cursorId` to override the generated value. The prefix is configurable because Grok Build's classification depends on which built-in API-key toggles are enabled.

### Secret Storage

On Windows, API keys and AWS secrets are stored in **Windows Credential Manager**:

```text
AnyCursor/provider/<name>/apiKey
AnyCursor/provider/<name>/secretAccessKey
AnyCursor/model/<model>/apiKey
```

The config file keeps references only:

```json
"apiKeyRef": "AnyCursor/provider/opencode/apiKey"
```

Environment references such as `${OPENCODE_API_KEY}` remain supported and are not copied into the credential store. Clearing a key in the dashboard deletes its credential-manager entry.

### Dashboard and API

```text
GET  /api/status          gateway, config, providers, active models
GET  /api/models          effective model list
GET  /api/config          redacted config + warnings + restart requirements
POST /api/config          validate, back up, save, apply live
POST /api/config/reload   reload the file from disk
POST /api/lookup-model       limits, reasoning and capabilities for a model id
GET  /api/catalog            cached provider model lists + models.dev status
POST /api/catalog/sync       sync one provider (body.provider) or every provider
GET  /api/models-dev/providers   catalogue providers for the picker
GET  /health              health endpoint
```

Host, port, upstream and data-directory changes require a gateway restart. Model, provider and routing changes apply live.

## Windows Lifecycle

```powershell
npm run install:windows
npm run install:windows:admin
npm run uninstall:windows
```

Uninstall removes the extension, the watchdog and login/Startup prewarm, and the shortcut flag. Your config and logs stay in `%LOCALAPPDATA%\AnyCursor` unless you pass `-RemoveData`. Run `node scripts/patch-grok-build.js --restore` separately if you applied the local compatibility setup and want the original Grok Build files back.

Shortcut backups live in:

```text
%LOCALAPPDATA%\AnyCursor\backups\shortcuts
```

Grok Build command palette:

```text
AnyCursor: Open Settings
AnyCursor: Open Configuration File
AnyCursor: Doctor
AnyCursor: Repair Grok Build Shortcuts
AnyCursor: Start Gateway
```

### Agent Window and the IDE window

Grok Build 3.x has two surfaces:

| Surface | Third-party extensions | AnyCursor models | AnyCursor commands |
| --- | --- | --- | --- |
| Agent Window (glass, default) | No — Grok Build scans a fixed allowlist of its own extensions | Yes | No |
| IDE window (`Cursor.exe --classic`) | Yes | Yes | Yes |

Models work in both: the Agent Window reads them from the private-inference config AnyCursor writes, and the IDE window asks the gateway directly. The gateway is a normal background process, not an extension: the watchdog task starts it at login and restarts it within seconds if it exits. Nothing needs to be activated first.

Open an IDE window when you want the status bar item, `AnyCursor: Doctor`, or the other commands. Shortcuts keep opening the Agent Window, and that is fine.

### About `--test-backend-url`

`--test-backend-url` is Grok Build's old internal switch for pointing the desktop app at another backend. Up to 3.33 it worked in release builds. **Grok Build 3.34 and newer deprecate and ignore it in release builds** (3.34.23 logs `Ignoring '--test-backend-url': it works only in development builds.`), and newer builds have continued renaming or removing bundled internals. AnyCursor keeps the flag only for older 3.x shortcuts; on 3.34+ it does not depend on the flag and uses Grok Build's private-inference transport instead (see below).

### Grok Build 3.34 and the private-inference path

From 3.34 Grok Build can talk to an OpenAI-compatible endpoint through private inference without the launch flag. AnyCursor writes that endpoint as a private-inference config and applies a small, local, reversible compatibility setup so the release build accepts it:

- `%LOCALAPPDATA%\AnyCursor\grok-build-private-inference.toml` lists the gateway (`/v1`, `responses` backend) and every enabled AnyCursor model with the dashboard's context window, long-context threshold, output limit, vision flag and reasoning effort tiers. Those fields become the model's Context and Reasoning switches in the picker and the per-model details.
- `scripts/patch-grok-build.js` adjusts the Molten engine (`molten\dist\engine\engine.cjs`), the agent-host daemon (`...\cursor-agent-host\...\daemon.cjs`) and the desktop/glass workbench (`out\vs\workbench\workbench.desktop.main.js` and `workbench.glass.main.js`). The engine and daemon changes let private inference use the configured endpoint, include AnyCursor models in the catalog and admit runs locally. The workbench changes enable and merge the AnyCursor catalog in the newer model picker (3.35.11) and guard the F6 / Shift+F6 part-focus probe when the horizontal layout has no registered activity bar, so it skips the missing part instead of throwing `Unknown part workbench.parts.activitybar`. It is a local, reversible compatibility setup: originals are backed up before the first write, `--restore` puts them back, and `--check` reports what is applied. The desktop workbench's checksum entry in `product.json` is kept in step with the file on disk, so Grok Build's installation-integrity checks pass; the other checksum-listed workbench/extension-host files stay stock.
- Every patched file is copied to `%LOCALAPPDATA%\AnyCursor\backups\grok-build\<version>\` before the first write. `--restore` puts the originals back (or, when a file was patched before the backup existed, reverses the patch set in place). `--check` reports what is applied, and a drifted Grok Build build is reported instead of partially patched.

Run it yourself at any time:

```powershell
node scripts/patch-grok-build.js            # apply (default)
node scripts/patch-grok-build.js --check    # report
node scripts/patch-grok-build.js --restore  # put the originals back
```

A patched engine is loaded the next time Grok Build starts. If Grok Build is updated with a build whose internals moved, the script says which patch no longer matched instead of writing a broken file.

### Grok Build updates and telemetry

Grok Build updates itself several times a week. AnyCursor is built so an update cannot quietly break it:

- **Small, reversible client patch.** From 3.34 AnyCursor patches the bundled JavaScript files described above (the Molten engine, agent-host daemon and desktop/glass workbench) and keeps the desktop workbench checksum in `product.json` aligned. Nothing else is touched: not `Cursor.exe`, not `app.asar`, not the installed extension. Originals are backed up per Grok Build version first and restored with `--restore`; each file is patched atomically and a drifted build is reported instead of writing a broken bundle.
- **Watchdog re-applies it.** The hidden **AnyCursor Gateway Watchdog** checks every minute. When Grok Build's engine, daemon or workbench files change (an update), or when the AnyCursor config changes, it re-runs the patch script and keeps the private-inference TOML in step with the AnyCursor models. If it cannot patch a new build it logs it in `%LOCALAPPDATA%\AnyCursor\logs\shortcut-guard.log`.
- **Shortcut guard.** The same watchdog repairs Desktop, Start Menu and taskbar shortcuts when Grok Build's version changes or a shortcut loses the flag. With the private-inference config installed it does not warn about a missing flag: 3.34+ does not use one. The check runs inside the watchdog's windowless executable, so no console window appears.
- **One assumption.** The private-inference transport and bundled workbench files are Grok Build internals, not a public API, and Grok Build keeps renaming or removing them. A future build can move them; the script then refuses that patch and reports the unmatched anchor instead of pretending to work.

Telemetry is blocked at the gateway by default:

```json
"privacy": { "blockTelemetry": true }
```

Grok Build sends analytics, metrics, traces and log uploads through the same backend URL as inference, so AnyCursor sees them. With blocking on, those requests get an empty success response and are **not forwarded**; only the path is logged (`telemetry-blocked`), never the body or headers. Inference, model catalog, auth, dashboard and agent calls are never matched. Statsig feature-gate bootstrap (`AnalyticsService/BootstrapStatsig`) is explicitly forwarded: it is a config fetch, not an upload, and Grok Build uses it for feature availability. Set `blockTelemetry` to `false` only if you are debugging a Grok Build client issue.

This covers traffic Grok Build routes through the backend. A few endpoints are contacted directly by the client, outside AnyCursor:

- `metrics.cursor.sh` is Grok Build's direct metrics host.
- `telemetry.cursor.sh` does not resolve (checked November 2026); it is not the active endpoint.
- Sentry crash reporting uses a shared domain (`*.ingest.sentry.io`), so AnyCursor does not block it globally.

For an optional, reversible OS-level block of the direct host, run an elevated PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\privacy.ps1 -Enable
powershell -ExecutionPolicy Bypass -File scripts\privacy.ps1 -Status
powershell -ExecutionPolicy Bypass -File scripts\privacy.ps1 -Disable
```

It edits only a marked block in the hosts file, keeps a backup, and flushes DNS.

**What this does and does not do.** Blocking telemetry reduces what Grok Build's diagnostics receive about your machine and proxy setup. It does **not** make an unsupported client configuration sanctioned, and it does not guarantee that Grok Build's own abuse systems will never flag an account. Do not share Grok Build accounts or tokens between people, do not rotate through accounts, and do not use the gateway to serve Grok Build's paid models to others. AnyCursor is for your own BYOK providers.

## Development

```powershell
cd E:\AnyCursor
```

Run the gateway manually:

```powershell
node src\gateway\index.js --config C:\path\to\anycursor.json
```

### Project Layout

```text
AnyCursor/
|-- assets/          logo artwork
|-- extension/       Grok Build extension: supervision, settings, lifecycle
|-- public/          Local dashboard and settings UI
|-- packaging/       Linux nfpm config, systemd unit, sysusers/tmpfiles, scripts
|-- deploy/          VPS, systemd, Docker, Linux packages and Caddy recipes
|-- SECURITY.md      Threat model, roles and operator checklist
|-- src/
|   |-- gateway/     h1/h2c gateway, RunInference, live turns
|   |-- providers/   OpenAI, Anthropic, Google, Azure, Bedrock
|   |-- catalog/     AvailableModels merge, model metadata
|   |-- config/      validation, hot reload, credential storage
|   `-- cursor/      Grok Build state and model IDs
|-- scripts/         installer, shortcuts, migrations, diagnostics
`-- schema/          configuration schema
```

## Troubleshooting

### Grok Build says "Cursor Subscription Required"

Grok Build is blocking the turn before it reaches AnyCursor. Check:

- the selected model uses a non-BYOK `cursorId` such as `claude-anycursor-...`
- old chats and the composer selection were migrated to that ID
- Grok Build's cached model catalog does not still contain the old ID

### "Local loop can't run this model"

The local loop needs `run_ready` prompt metadata and a recognized model family. Update AnyCursor, then select the AnyCursor model again. If the message names an unrecognized family, the cached Grok Build catalog is stale.

### Extensions don't load in Grok Build's Agent Window

Expected in Grok Build 3.x: the Agent Window scans a fixed allowlist of Grok Build's own extensions, so AnyCursor's status bar item and commands stay absent there. That does not affect models — the gateway runs independently of the extension. Open an IDE window (`Cursor.exe --classic`) if you need the commands. See [Agent Window and the IDE window](#agent-window-and-the-ide-window).

### Models are missing from the model picker

Grok Build reads the model catalog when a window opens. If the gateway was down at that exact moment, that window lists native models only. The watchdog starts the gateway within seconds; reload the window (command palette → **Reload Window**) or reopen Grok Build to fetch the catalog again.

On 3.34 and newer the picker is filled from `%LOCALAPPDATA%\AnyCursor\grok-build-private-inference.toml`, which AnyCursor regenerates from your config. If the picker shows no AnyCursor models at all, run `node scripts/patch-grok-build.js --check` (or look at `logs\shortcut-guard.log`): a Grok Build update that moved the bundled engine files leaves patches unapplied until the watchdog reports it.

### Private inference says "not configured" or "not enabled for this team"

That message comes from Grok Build, not AnyCursor, and it means its private-inference config was rejected at startup or the client patch is not applied.

- `node scripts/patch-grok-build.js --check` should report every patch applied.
- `logs\shortcut-guard.log` and `%USERPROFILE%\.grok\agent-host-daemon\daemon.log` record the reason the daemon logged (for example a model without a context window).
- Restart Grok Build after patching or after the TOML changed: the daemon reads the config once at startup.

### Context usage chart is empty for AnyCursor models

Update to 0.7.15 and restart Grok Build. Earlier builds left the Context Usage tray empty for BYOK turns; current releases advertise the model's context and output limits from the dashboard and fill the tray (for example `1% Full` with the token estimate). If it is still empty, run `node scripts/patch-grok-build.js --check` and confirm the gateway and extension are the 0.7.15 versions.

### Grok Build refuses a native model ("does not support custom API keys")

Grok Build gates its own models by plan. On a free plan the agent backend allows only the included set (often just Auto); selecting another native model is refused by Grok Build before the request reaches AnyCursor, so nothing appears in `traffic.ndjson` and no AnyCursor setting can unlock it. Models you add to AnyCursor keep working.

On a paid plan the same message can also appear when a custom provider key or an **Override OpenAI Base URL** is stored in Grok Build's **Settings → Models → API Keys**: Grok Build tries the custom-key path, and some first-party models do not accept it. AnyCursor never reads or changes that configuration. See [Grok Build settings AnyCursor does not need](#grok-build-settings-anycursor-does-not-need).

### Grok Build update fails with "Access is denied: resources"

Grok Build's updater renames the whole `resources` directory while Grok Build is
supposed to be closed. Two things can hold a handle on it:

- a leftover `Cursor.exe` helper (`gitWorker`, `jsonServer`, an extension host)
  or a stuck `CodeSetup`/`inno_updater` process;
- a PATH entry that points inside the install directory. Grok Build's installer adds
  `<install>\resources\app\bin` so the `cursor` CLI works, and other Electron
  tools (VS Code forks, editors, terminals) keep directory handles on PATH
  folders for as long as they run. That handle survives Grok Build closing and
  blocks every update with `Access is denied`.

AnyCursor does not patch `resources`; the shortcut guard pauses while an updater
or installer runs so it cannot race the swap. The repair script handles both
causes:

1. It closes Grok Build and ends leftover Grok Build/installer processes.
2. It detects PATH entries inside the install directory, installs the `cursor`
   CLI shim at `%LOCALAPPDATA%\AnyCursor\bin\cursor.cmd` and rewrites the user
   PATH to point at the shim. The `cursor` command keeps working and the install
   directory leaves PATH.
3. If Grok Build already downloaded an update into `<install>\_` and failed to
   promote it, the script checks the staged signature and version, copies it
   over the install without renaming `resources`, and clears the stale
   update-supervisor state. A staged folder with new `resources` but no
   `Cursor.exe` is a commit that stopped halfway; finishing it fixes an install
   whose `Cursor.exe` and `resources\app` versions differ (the usual reason
   Grok Build closes instantly or never opens a window).

Grok Build's installer re-adds its own PATH entry on every update, so the shortcut
guard repeats the PATH fix on its normal tick. The guard also finishes an
interrupted commit by itself: when `Cursor.exe` and `resources\app` differ (or
the update journal still says `committing`) and Grok Build is closed, it runs this
repair and logs the result to
`%LOCALAPPDATA%\AnyCursor\logs\shortcut-guard.log`. `-ReportOnly` shows the
mismatch between `Cursor.exe` and `resources\app` without changing anything.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\repair-cursor-update.ps1
```

`-ReportOnly` inspects without changing anything; `-FixCliPath` and `-Promote`
act without prompts; `-NoLaunch` skips the relaunch. Restart other editors and
terminals after the PATH change so they release the old directory handle.

If the update still fails, run the official Grok Build installer again; a clean
installer run replaces `resources` reliably. The update repair script itself never
patches Grok Build and never deletes user data or settings; the separate
`scripts/patch-grok-build.js` compatibility setup only touches the known bundled
files and `product.json` checksum on demand and backs them up first (run it again
after reinstalling).

### Gateway is down

```powershell
Invoke-RestMethod http://127.0.0.1:43110/health
```

Then run **AnyCursor: Doctor** from the Grok Build command palette.

## Security

- Provider keys, model keys and the owner token are encrypted at rest with AES-256-GCM using a host key outside the config file.
- Access is attribute-based: role, token type, network zone, resource and action all participate, and public clients can never write configuration.
- Delegated tokens are scoped (`admin`, `viewer`, `client`), stored only as SHA-256 hashes, optionally expiring and revocable from the dashboard.
- Provider secrets are never returned by the API, including to admins; only the owner boundary can manage grants.
- Login cookies are HttpOnly/SameSite, state-changing requests are origin-checked, login and writes are rate-limited, and decisions land in `logs/access.ndjson`.
- A public bind without a token refuses to start; loopback, RFC1918 and Tailscale clients are trusted by default.

Secrets are stored in an authenticated encrypted envelope. On Windows the host key lives in **Windows Credential Manager**, not next to the config; on other platforms it is a `0600` file under `secrets/`. Plaintext configs migrate on load and the migration backup is encrypted as well. **Back up the host key** — without it the config cannot be decrypted. Knowing the format does not reveal the key; if someone obtains the key or controls the host, that is host compromise and encryption cannot stop it.

See [SECURITY.md](SECURITY.md) for the threat model, role matrix and operator checklist.

## Principles

- **Grok Build stays Grok Build.** Native models, tools, MCP, subagents, approvals and history remain native; native model availability follows your Grok Build plan.
- **No localhost lock-in.** Run the gateway on a VPS, homelab or Tailscale node; Grok Build connects to any reachable address.
- **AnyCursor has no limit.** Local, LAN, VPS, homelab or Tailscale — the same gateway, wherever it runs.
- **Your keys stay yours.** BYOK traffic goes through your own gateway, not a separate hosted service.
- **Open Grok Build normally.** No launcher and no visible companion app.
- **Configuration over hardcoding.** Providers, endpoints, models and display names are data.
- **Yours by default.** Secrets live in Windows Credential Manager, environment variables or the encrypted host vault.

## Frequently asked questions

### What is AnyCursor?

AnyCursor is an open-source, self-hosted model gateway and Grok Build (formerly Cursor) extension by Engram Labs. It lets you use your own API keys and models inside the editor while keeping its native Agent, tools, MCP servers, subagents, approvals and history.

### Is AnyCursor the same as Cursor or Grok Build?

No. Cursor is the AI code editor that was renamed **Grok Build** after the acquisition by xAI. AnyCursor is an independent third-party project that adds a BYOK model gateway to that editor. It does not redistribute or ship modified Grok Build code; on Grok Build 3.34+ it applies a small, local, reversible compatibility setup with backups and a one-command restore (see [Grok Build 3.34 and the private-inference path](#grok-build-334-and-the-private-inference-path)), and keeps the desktop workbench checksum entry in `product.json` aligned with the local setup.

### Is AnyCursor free?

Yes. AnyCursor is MIT licensed and free to self-host. You pay only your own model provider for inference.

### Is AnyCursor affiliated with xAI, Cursor or Anysphere?

No. AnyCursor is an independent project by Engram Labs, not affiliated with, endorsed by or sponsored by xAI, Grok Build, Cursor or Anysphere. Product names are used only to describe compatibility.

### Where is the official AnyCursor GitHub repository?

The only official repository is [github.com/EngramLabs-si/AnyCursor](https://github.com/EngramLabs-si/AnyCursor). Forks and mirrors are not affiliated with Engram Labs.

### How do I install AnyCursor on Windows?

Clone the repository and run the installer:

```powershell
git clone https://github.com/EngramLabs-si/AnyCursor.git
cd AnyCursor
npm run install:windows
```

The installer seeds `%LOCALAPPDATA%\AnyCursor\config.json`, builds and installs the extension, registers the gateway watchdog, points older (3.33 and earlier) Grok Build shortcuts at the local gateway, and configures Grok Build 3.34+ through the private-inference TOML and local reversible compatibility setup.

### Does AnyCursor support Linux?

AnyCursor 0.7.15 "Pulse" ships Linux **server** packages as an alpha for Ubuntu, Debian, AlmaLinux, Rocky Linux, Fedora and Arch Linux on `x86_64`. The package runs the gateway under systemd and bundles Node.js. Linux desktop integration is planned for a later release. See [deploy/linux/README.md](deploy/linux/README.md).

### Does AnyCursor work with native tools, MCP servers and subagents?

Yes. Only model transport changes. The editor's native Agent, tool calls, MCP servers, subagents, approvals and history stay exactly as they are.

### Which providers can I use?

Any OpenAI-compatible endpoint plus Anthropic Messages, Google Gemini, Azure OpenAI and AWS Bedrock. See [Supported providers](#supported-providers).

## License

MIT © AnyCursor
