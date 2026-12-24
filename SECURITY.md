# Security model

AnyCursor runs a gateway that can hold provider keys and serve inference. This
document describes what is protected, how, and what remains the operator's
responsibility.

## Trust boundary

The **host that runs the gateway** is the trust boundary. The owner — the person
who installed AnyCursor on that host — controls the configuration, the host key
and the owner token.

Anything outside that host is untrusted:

- browsers and API clients,
- LAN, tailnet and public network peers,
- delegated users (admin, viewer, client grants),
- copies of the config file or backup files.

If the operating system or the gateway process is compromised, the attacker is
inside the trust boundary. No application-level control can undo that.

## Secrets at rest

Provider keys, model keys, AWS secrets and `gateway.accessToken` are encrypted
with **AES-256-GCM** before they are written to disk.

- On Windows, the host key is stored in **Windows Credential Manager** (DPAPI)
  and is not kept next to the config. On other platforms it is a random 32-byte
  file at `<gateway.dataDir>/secrets/host.key` with owner-only permissions
  (mode `0600`). The Linux package uses `/var/lib/anycursor/secrets/host.key`,
  owned by the `anycursor` service user in a `0700` directory.
- The Linux service runs as `anycursor`, binds to loopback by default, and
  relies on full-disk encryption plus the service user boundary. Back up the
  host key separately from the config.
- The config contains only an authenticated encrypted envelope; no key material
  is stored with it.
- Existing plaintext configs are migrated on load; an **encrypted**
  `*.encryption.bak` is written first.
- Environment placeholders such as `${OPENCODE_API_KEY}` are not encrypted;
  they are resolved at load time.
- On Windows with Credential Manager available, provider keys are protected by
  Windows DPAPI; the host vault covers the owner token and any remaining inline
  values.

**Back up the host key.** On Windows, export it from Credential Manager with the
credential helper before moving profiles or machines. On other platforms, back
up `secrets/host.key`. Without the key, encrypted values cannot be recovered.

Knowing the algorithm and layout does not reveal the key: AES-256-GCM is only
decryptable with it. If an attacker obtains the host key itself, or controls the
host, encryption cannot protect you — that is host compromise, and it is outside
what any application-level vault can stop.

## ABAC, not just roles

Authorization is evaluated from attributes, not only a role name:

| Attribute | Values |
| --- | --- |
| role | owner, admin, viewer, private, client |
| token type | owner token, scoped grant, private/loopback session |
| network | loopback, private (RFC1918/Tailscale/ULA), public |
| resource | dashboard, status, config, models, providers, usage, grants, inference, secrets |
| action | read, write, run, manage |
| grant expiry | active / expired |

Policy:

| Role | Read | Write config | Run inference | Manage grants |
| --- | --- | --- | --- | --- |
| owner | everything | yes | yes | yes |
| admin | dashboard, status, config, models, providers, usage | no | yes | no |
| viewer | dashboard, status, config, models, providers, usage | no | no | no |
| private (no token, trusted network) | dashboard, status, config, models, providers, usage | no | yes | no |
| client (scoped token) | nothing | no | yes | no |

Additional attribute rules:

- a **public**-network principal can read and run scoped inference, but can
  never write configuration or manage grants, even as admin;
- `secrets` is denied to every role except owner and is **not exposed by any
  API**; the dashboard only shows whether a secret exists;
- expired grants resolve to anonymous;
- loopback with private trust is the only implicit owner session.

## Delegation

The owner creates scoped grants from **Dashboard → Access** or `POST
/api/access/grants`.

- Tokens are random 256-bit values, shown once; only a SHA-256 hash is stored.
- Roles: `admin`, `viewer`, `client`.
- Optional expiry, up to 365 days.
- Revoke immediately with `DELETE /api/access/grants?id=...`.
- A delegated user never sees provider keys, the owner token or the host key.
  Encrypted config data is useless without the host key, which stays on the
  server.

## Dashboard and API hardening

- login page with an HttpOnly, SameSite=Strict cookie;
- owner token or scoped grant for login; client grants cannot open the dashboard;
- cross-origin state-changing requests are rejected (Origin/Host check);
- per-IP login rate limit (8/minute) and write rate limit (30/minute);
- security headers: CSP, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy`, `Permissions-Policy`, HSTS when TLS is detected;
- `/health` is the only unauthenticated endpoint; it contains no secrets;
- access decisions and grant changes are appended to
  `<dataDir>/logs/access.ndjson` (no tokens are logged);
- request bodies are size-limited; config is validated before it is written.

## Public exposure

A public bind without a token refuses to start. The supported remote paths are:

1. **Tailscale / private network** — the gateway binds to a private IP; Grok Build
   connects over WireGuard.
2. **SSH tunnel** — the gateway binds to loopback; only the tunnel is exposed.
3. **Caddy + TLS + basic auth** — for the dashboard. Grok Build cannot send basic
   auth credentials, so keep Grok Build on Tailscale/SSH.

`gateway.allowInsecureRemote: true` is an explicit operator override. Use it
only behind another network control you trust.

## Client updates, compatibility and telemetry

AnyCursor does not redistribute Grok Build or ship modified Grok Build code.
Older Grok Build 3.33 and earlier are routed with a launch flag (`--test-backend-url`)
on ordinary user shortcuts plus an external gateway supervised by a per-user
task. **Grok Build 3.34 and newer deprecate and ignore that flag in release
builds**, and later builds keep renaming or removing bundled internals. AnyCursor
therefore writes `%LOCALAPPDATA%\AnyCursor\grok-build-private-inference.toml`
from the dashboard models and applies a small, local, reversible compatibility
setup to the Molten engine, the agent-host daemon, and the desktop/glass
workbench (`out\vs\workbench\workbench.desktop.main.js` and
`workbench.glass.main.js`). The workbench changes enable and merge the AnyCursor
catalog in the newer model picker and guard the F6 / Shift+F6 part-focus probe
against a missing horizontal activity bar. The desktop workbench's checksum
entry in `product.json` is kept in step with the file on disk, so its
installation-integrity checks pass; the other five checksum-listed
workbench/extension-host files stay stock.

Every file touched by the compatibility script is copied to
`%LOCALAPPDATA%\AnyCursor\backups\grok-build\<version>\` before the first write;
files are patched atomically, `node scripts/patch-grok-build.js --restore`
restores the originals and `--check` reports what is applied. A Grok Build
update replaces its own files; the compatibility script checks its anchors and
reports drift instead of writing a broken file.

**Watchdog.** The hidden Gateway Watchdog checks every minute. It:

1. re-applies the shortcut flag when an older Grok Build's version changes or
   a shortcut loses it;
2. on Grok Build 3.34+ re-applies the compatibility script when the engine,
   daemon, workbench files or AnyCursor config change, and keeps the
   private-inference TOML in step with the dashboard models;
3. records client routing (`private-inference`, `launch-flag` or `none`) in
   `/api/status` and the dashboard;
4. surfaces warnings for a client that is running without a supported route
   (legacy shortcut builds only; 3.34+ does not use the flag).

A running process cannot be fixed in place; the alert says to restart Grok
Build.

**Telemetry.** Grok Build sends analytics, metrics, traces and log uploads through
the same backend URL as inference. With `privacy.blockTelemetry` enabled
(default), the gateway returns an empty success response and does not forward
those paths. Only the path is logged; bodies and headers are not. Inference,
catalog, auth, dashboard and agent calls are not matched. The list is narrow on
purpose and can be reviewed in `src/gateway/privacy.js`. Statsig feature-gate
bootstrap is explicitly forwarded: it is a config fetch, not an upload.

Direct client endpoints are outside the gateway. `metrics.cursor.sh` can be
blocked with the optional `scripts/privacy.ps1` hosts helper (elevated,
reversible, marked block, backup). `telemetry.cursor.sh` does not resolve as of
November 2026. Sentry is not blocked because `*.ingest.sentry.io` is shared with
other applications.

**Limits.** This is privacy hardening, not a way to make an unsupported
configuration sanctioned. Blocking diagnostics does not guarantee that Grok Build's
own account or abuse systems will never act on unusual usage. Do not share
Grok Build accounts or tokens, and do not use the gateway to serve Grok Build's paid
models to other people. Use AnyCursor in line with the terms of the services you
connect to.

**Residual risk.** `--test-backend-url` is deprecated and ignored for Grok Build
3.34+ (and newer builds may remove it or related code entirely), and the
private-inference path and bundled workbench files are Grok Build internals, not
a public API. Later builds can rename or remove them; the compatibility script
then refuses that patch and logs the unmatched anchor instead of pretending to
work. Check `node scripts/patch-grok-build.js --check` and the release notes
before upgrading Grok Build.

## Out of scope

- a compromised host, root/admin account or malware inside the trust boundary;
- anyone who can read `host.key` or the owner token;
- Grok Build's own backend, account decisions and client updates beyond the local
  compatibility setup and legacy launch flag; telemetry that traverses the gateway is
  blocked, but direct endpoints and Grok Build's fraud systems are not controlled
  here;
- provider-side logging, retention and abuse policies;
- denial of service at the network layer (use a firewall / proxy).

## Operator checklist

- [ ] Bind to loopback, a private IP or Tailscale; never expose 43110 directly.
- [ ] Keep `host.key` backed up and readable only by the service user.
- [ ] Use a long random owner token; rotate it with
      `ANY_CURSOR_ACCESS_TOKEN` if it may have leaked.
- [ ] Create per-person grants instead of sharing the owner token.
- [ ] Put TLS in front of any public dashboard.
- [ ] Review `logs/access.ndjson` after adding users.
- [ ] Keep Node.js and AnyCursor updated.
- [ ] Leave `privacy.blockTelemetry` on unless you are debugging a Grok Build
      client issue.
- [ ] After a Grok Build update, check the dashboard for routing and compatibility
      status, and run `node scripts/patch-grok-build.js --check`; newer builds may
      change internals, and restart Grok Build after patching.
- [ ] On Linux, keep `/etc/anycursor` and `/var/lib/anycursor` owned by
      `anycursor`, with full-disk encryption enabled.
- [ ] On Linux, set `ANY_CURSOR_ACCESS_TOKEN` before binding to a non-loopback
      address.

Report vulnerabilities privately through the repository's security advisory
form rather than a public issue.
