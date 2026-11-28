# How agent-device works internally

Version: `agent-device` **0.21.44** (npm package, upstream tag [`v0.21.44`](https://github.com/callstack/agent-device/tree/v0.21.44)). Written 2026-11-28.

## Summary

- agent-device reads the platform's **native accessibility tree** rather than pixels. A regular snapshot is clipped to what is on screen; `--raw` keeps the frames the provider reported.
- **iOS Simulator** snapshots come first from a private accessibility reader that runs inside the simulator (the "simulator AX bridge", producer `simulator-ax-bridge`). The bridge refuses screens it can't read faithfully, and those captures fall back to the XCTest runner (`apple-runner`). iOS interactions, physical iOS and tvOS go through XCTest.
- **Android** snapshots come from an instrumentation APK that agent-device installs and runs through `adb` (producer `android-uiautomator`, output `uiautomator-xml`). I found no plain `uiautomator dump` fallback. If the helper fails, the snapshot fails. Taps and keys go through the same APK (`UiAutomation.injectInputEvent`) first, then fall back to `adb shell input`.
- The CLI, the stdio MCP server and the Node API all talk to **one local daemon per state directory**. On loopback the default transport is a TCP socket on `127.0.0.1` carrying newline-delimited JSON. It is not a Unix socket, and it is not JSON-RPC. HTTP (`POST /rpc`, JSON-RPC 2.0) serves remote daemons and `agent-device proxy`.
- On cost, I ran no benchmarks. As measured here, the MCP `tools/list` holds **64 tools, about 131 KB of JSON** by default and about 224 KB with `--structured`. Top-level CLI help is about 3 KB. The official docs don't compare CLI and MCP on token cost.

Evidence labels used below:

- **[source]**: confirmed in the shipped package (`dist/src/*.js` bundle, helper sources) or upstream source at the tag.
- **[docs]**: stated in the README, built-in help or agent-device.dev, but not traced into code.
- **[measured]**: observed by running a read-only command locally.
- **[unverified]**: not confirmed.

Package paths below are relative to the installed package root (`$(npm root -g)/agent-device/`). `G/` stands for `https://github.com/callstack/agent-device/blob/v0.21.44/`.

## 1. What it sees

| Claim | Status | Evidence |
| --- | --- | --- |
| Snapshots come from the app's accessibility tree, not from screenshots. Screenshots and video are evidence, or a fallback when accessibility data is poor. | [docs] | `README.md` ("Snapshots come from the app's accessibility tree…"), `agent-device help` ("Coordinates are last resort…") |
| `snapshot -i` lists only interactive elements, with refs `@eN`. Refs go stale after mutations. Scoped output pins refs as `@eN-s<generation>`. | [docs] | `agent-device help`, `agent-device help snapshot` |
| A regular snapshot is **clipped**. On iOS, elements wholly outside the visible area are left out. On Android, rects are clipped to the status and navigation bars and fully covered content is left out. `--raw` keeps the reported frames byte for byte. A zero-area frame is marked `[unmeasured]`. | [docs] | `agent-device help snapshot` |
| `--json` is an output format of the same snapshot, with `snapshotQualityNotes`. It is **not** a separate "full provider tree". `--raw` is the unfiltered mode. | [docs] | `agent-device help snapshot` (corrects preliminary claim 1) |
| Repeated identical Android snapshots return a compact "unchanged" acknowledgement unless you pass `--force-full`. | [docs] | `agent-device help snapshot` |
| Known producers: `apple-runner`, `simulator-ax-bridge`, `appium-source`, `revyl-ios-tree`, `revyl-android-tree`, `android-uiautomator`, `cdp-dom`, `harmonyos-uitest`, `macos-helper`, `linux-atspi`, `agent-browser`. | [source] | `dist/src/*.d.ts` (`type KnownSnapshotProducer`) |
| Other evidence channels include logs, network, perf, trace, record, React DevTools, CDP, crash symbolication (`debug`) and audio. | [docs] | `agent-device help commands` |
| Linux reads AT-SPI. | [docs] | `README.md` "How it works", `linux/atspi-dump.py` |

**Q2: What does the `@eN` notation mean? Give a small example.**

`@eN` is a **ref**: a short handle for one element in the latest snapshot. The `@` marks it as a ref rather than text, `e` stands for element, and `N` is its number in that snapshot's output. Commands accept a ref wherever they take a target, so the agent copies the handle and doesn't need to build a selector or work out coordinates [docs: `README.md` quick start; `help workflow`, "Targets"].

Example, adapted from the README's iOS Contacts walkthrough (refs vary per run):

```text
$ agent-device snapshot -i
@e2 [button] "Add"                      <- ref, role, accessible name

$ agent-device press @e2 --settle       # tap that element, then print what changed
+ @e7 [text-field] "First name"         <- "+" = new element, with a ref

$ agent-device fill @e7 "Ada" --settle
- @e7 [text-field] "First name"         <- "-" = gone in this form
+ @e14 [text-field] "Ada"               <- same field, new ref after the change
= @e15 [text-field] "Last name"         <- "=" = unchanged
```

Rules [docs: `README.md`, `help workflow`, `help snapshot`]:

- **A ref is valid only for the output that printed it.** After `press`, `fill`, `type`, `scroll`, `back` or an app change, the old numbers can point at nothing or at a different element. Use the refs from the `--settle` diff, or take a new `snapshot -i`. `open --relaunch` clears them completely. In the example, the field was `@e7` and became `@e14` once its value changed.
- **Pinned form `@eN-sG`:** `-sG` names the ref generation `G` that issued it. `--scope` output and `audit` print refs this way. A pinned ref from an older generation is rejected instead of hitting whatever now has that number.
- **A ref is not the element's identity.** For steps that must hold across screens or runs (replay scripts), use selectors such as `id="experiment-T2"` or `role=button label="Add"`. A literal `@handle` inside a selector is just text (`label="@handle"`).
- **Use the full ref:** copy `@e12` or `@e12-s4` exactly. Placeholders like `@eN` in docs are not valid refs.

In this repo, refs are fine for one-off exploration. Findings should quote selectors or `testID`s, because ref numbers change between runs.

**Q3: What are producers, and why are there names like `revyl-*`?**

A producer is the component that **produced a snapshot tree**. It is a snapshot source, not an input or gesture mechanism. Each snapshot is tagged with two names [source: `dist/src/sdk-selectors.d.ts`, `SnapshotProvenance`, `KnownSnapshotProducer`]:

- **backend (channel):** the platform family that shapes the tree: `xctest` (Apple), `android`, `harmonyos-arkui`, `macos-helper`, `linux-atspi`, `web`.
- **producer:** the program that actually read the tree on that channel.

The list mixes local readers with cloud-provider readers, because a device in a cloud can only be read through that provider's API. The registry, `SNAPSHOT_PRODUCERS` in `dist/src/sdk-batch.js`, maps each producer to its channels and quality traits:

| Producer | Channel | What reads the tree | Truncation reported | Residue |
| --- | --- | --- | --- | --- |
| `simulator-ax-bridge` | xctest | Local iOS Simulator AX bridge (section 2) | yes | source-measured |
| `apple-runner` | xctest | agent-device's XCTest runner: the bridge's fallback, and physical iOS/tvOS | yes | source-measured |
| `android-uiautomator` | android | Local snapshot-helper APK, which emits UIAutomator XML (section 3) | yes | source-measured |
| `appium-source` | xctest, android | A WebDriver/Appium page-source call on a hosted device. In the bundle it is used by the BrowserStack runtime. | no | provider-derived |
| `revyl-ios-tree`, `revyl-android-tree` | xctest / android | The tree the Revyl cloud-device API returns. It comes from the separately installed `@agent-device/revyl` plugin. | no | provider-derived |
| `cdp-dom` | android | Chrome DevTools Protocol DOM. In the bundle it is required for provider Android TV, which is web-based TV apps. | yes | source-measured |
| `harmonyos-uitest` | harmonyos-arkui | HarmonyOS ArkUI `uitest` | yes | source-measured |
| `macos-helper` | macos-helper | Local macOS accessibility helper | yes | source-measured |
| `linux-atspi` | linux-atspi | AT-SPI (`linux/atspi-dump.py`) | yes | source-measured |
| `agent-browser` | web | Vercel's `agent-browser` (refs it issues itself) | yes | source-measured |

Sources: [source] `dist/src/sdk-batch.js` (registry), `dist/src/runtime13.js` + `dist/src/webdriver-ios-snapshot.js` (`appium-source`, imported by `browserstack*.js`), `dist/src/provider-plugin-catalog.js` (`revyl` → `@agent-device/revyl`), `dist/src/screenshot-runtime.js` (`provider-android-tv` requires `cdp-dom`); [docs] `help remote` (Revyl: `plugins add @agent-device/revyl`, `connect revyl`, `REVYL_API_KEY`).

Why the tag matters:

- **Different quality rules.** Provider-derived trees cannot report truncation. Settle uses a per-producer quiet window: 300 ms for the AX bridge, 500 ms for the others. The sparse-tree warnings also differ (`xctest-query` for the runner, `appium-page-source` for Appium).
- **Different role mapping.** Selector role matching normalizes type names per producer. For example, `XCUIElementType…`/`UI…`/`AX…` prefixes are stripped for `apple-runner`/`simulator-ax-bridge`, and Android `type`/`role` are mapped for `android-uiautomator` [source: `dist/src/sdk-batch.js`].
- **Plugins can add their own.** The type also accepts a `ThirdPartySnapshotProducer` (any string), so provider plugins such as Revyl, TestMu, webOS and Tizen can name new sources [source: `dist/src/sdk-selectors.d.ts`, `dist/src/provider-plugin-catalog.js`].

For this repo, only `simulator-ax-bridge`, `apple-runner` and `android-uiautomator` apply. When a finding quotes a snapshot, it is worth noting which one produced it: `snapshot --json` carries the provenance, and on iOS the producer depends on whether the bridge refused the capture. [unverified: that `--json` output exposes the producer field to the CLI user; the type is in the SDK.]

## 2. iOS Simulator snapshots: the simulator AX bridge

**Mechanism [source].**

- The bridge is Objective-C (`apple/snapshot-bridge/*.m`). It is not shipped as a binary. On first use, agent-device compiles it with `xcrun --sdk iphonesimulator clang … -mios-simulator-version-min=15.0 -fobjc-arc -framework Foundation -framework CoreGraphics …` (`dist/src/adapter.js`).
- It runs inside the simulator through `xcrun simctl spawn <udid> <bridge> serve <socket> --idle-timeout 60` (`dist/src/adapter.js`).
- The guest listens on an `AF_UNIX` stream socket created `0600` (`apple/snapshot-bridge/SnapshotBridge.m`, lines ~91–115).
- The framing is a big-endian `uint32` length followed by a UTF-8 JSON object, on both sides (`apple/snapshot-bridge/README.md`; `writeUInt32BE`/`readUInt32BE` framing in `dist/src/bridge-source.js`).
- The reader resolves `XCTAccessibilityFramework` at runtime, calls `initForRemoteAccess` and uses `userTestingSnapshotForElement:options:error:` (`apple/snapshot-bridge/SnapshotBridgeRuntime.m`, lines ~74–175).
- The private API shape is pinned to idb v1.5.2 (`apple/snapshot-bridge/README.md`, `apple/snapshot-bridge/LICENSE.idb`).
- The host side lives upstream in [`packages/platform-apple/src/snapshot-source/`](https://github.com/callstack/agent-device/tree/v0.21.44/packages/platform-apple/src/snapshot-source) (`bridge-source.ts`, `lifecycle.ts`, `depth-hints.ts`).

**Fallback to XCTest.** These refusals send a capture to the XCTest runner. All codes appear in the bundle (`dist/src/system-surface-foreground.js`, `dist/src/bridge-source.js`) and are described in `apple/snapshot-bridge/README.md`.

| Refusal | Trigger |
| --- | --- |
| foreground ownership | System UI covers the app, or the primary owner changes during capture |
| `system-surface-host-present` / `-unverified` | An out-of-process sheet such as `SafariViewService` is up, or the process table can't be read |
| `app-window-not-full-screen` | iPad app in a window (Stage Manager, Windowed Apps) |
| `remote-content-boundary` | An `AXRemoteElement` leaf under a WebKit view or `_UISceneHostingView` reaches the viewport |
| `window-coordinate-space-unresolved` | A window root is turned a quarter, so the app orientation is unknown |
| `snapshot-tree-changed` | A re-read returned fewer children (for example, cell recycling) |

Most refusals have "capture scope": only that capture goes to XCTest, and the next one tries the bridge again. A `remote-content-boundary` refusal routes the whole app generation to XCTest [docs: bridge README].

**Deep trees [docs, partly source].** One native request reads at most 65 levels. The AX server rejects requests that would return more than about 62 levels. In that case the bridge retries at lower depths (at most 2 retries) and fetches withheld children through continuations, up to 128 levels and 64 native requests per capture. Accepted depths are remembered as `nativeLevelsHint` per target, generation and producer, and expire after 8 hinted captures. Each capture emits the `ios_snapshot_source_recovery` diagnostic. Both identifiers are present in `dist/src/bridge-source.js` [source]. The numeric limits come from the README only.

**Other details.**

- Trait typing maps private traits so that bridge and runner trees agree: the tab-button trait (bit 28) becomes `Button`, and the text-entry trait (bit 18) becomes a text field [docs: bridge README].
- On provider simulators such as Limrun, the guest can't run. There the XCTest runner embeds the reader sources and serves a `snapshotBridge` command over its forwarded HTTP transport [docs: bridge README].
- `open` on an iOS simulator writes `com.apple.Accessibility ApplicationAccessibilityEnabled -bool YES` through `simctl spawn … defaults write` before launch [source: `dist/src/*.js`; docs: `help physical-device`].
- Interactions on iOS, plus all of physical iOS and tvOS, use XCTest [docs: `README.md` "How it works"].
- Pinch, rotate and transform use "private XCTest synthesis" [docs: `help gestures`].

For this repo: the XCTest tree (from either producer) is not VoiceOver output. VoiceOver doesn't run in the Simulator, as `CLAUDE.md` already says.

## 3. Android snapshots: the snapshot helper

**Helper APK [source].**

- `android/snapshot-helper/dist/*.manifest.json` declares:
  - package `com.callstack.agentdevice.snapshothelper`
  - runner `.SnapshotInstrumentation`
  - `outputFormat: "uiautomator-xml"`
  - `statusProtocol: "android-snapshot-helper-v1"`
  - minSdk 23, targetSdk 36
- The APK is bundled with the package and checked by sha256.

**Capture paths [source].** Both live in `dist/src/snapshot-helper-session*.js`.

- **One-shot.** `adb shell am instrument -w -e waitForIdleTimeoutMs … -e maxDepth … -e maxNodes …` returns base64 XML chunks in instrumentation status output.
- **Persistent session.** The helper listens on a `LocalSocket` named `agentdevice-snapshot-helper-<id>`, and the host reaches it with `adb forward … localabstract:` ([`LocalSocketSessionChannel.java`](https://github.com/callstack/agent-device/blob/v0.21.44/android/snapshot-helper/src/main/java/com/callstack/agentdevice/snapshothelper/LocalSocketSessionChannel.java)).

**UiAutomation settings.** The helper connects with `UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES` on API 24 and later, so a running TalkBack isn't suspended while agent-device reads the tree ([`SnapshotInstrumentation.java`](https://github.com/callstack/agent-device/blob/v0.21.44/android/snapshot-helper/src/main/java/com/callstack/agentdevice/snapshothelper/SnapshotInstrumentation.java), ~line 480) [source]. A capture may clear the node cache with `UiAutomation.clearCache()` [source: `dist/src/*.d.ts` comment].

**Annotations [source].** The producer is `android-uiautomator`. Each snapshot is annotated with `clickability`, `occlusionContext` and `screenReaderOrder` (`dist/src/*.js`, function building `{backend:'android', producer:'android-uiautomator'}`).

The screen-reader order is "Estimated from a port of TalkBack 16.2's rules, not observed". It leaves out auto-scroll, scrolling past the screen, the order across windows, and web content (`dist/src/snapshot-audit.js` and related; `help accessibility`). Treat it as a hint and confirm with `scripts/talkback.sh`.

**No plain `uiautomator dump` fallback [source, negative result].**

- The bundle has no `uiautomator dump` or `window_dump` call. Every `uiautomator` match is the producer id or the `uiautomator-xml` format name.
- `android-snapshot-helper-not-current` is not a fallback channel. It is the error thrown when the install policy is `current-only` (used for transient captures) and the installed helper version doesn't match. The default policy, `missing-or-outdated`, reinstalls the helper instead (`dist/src/snapshot-helper-session-lifecycle.js`).
- A failing helper throws `Android snapshot helper failed…` or `…is unavailable`.
- The `appium-source` producer exists, but only for hosted WebDriver providers. I did not confirm it as a local fallback [unverified].

**IME helper [source].** A second APK (`android/ime-helper/`, `com.callstack.agentdevice.imehelper/.TestInputMethodService`, protocol `android-ime-helper-v2`) types text through broadcasts carrying base64 text (`ACTION_INPUT_TEXT_B64`). agent-device records the previous IME and restores it afterwards.

## 4. Control surface

**Commands [docs].** `agent-device help commands` lists **78 commands**. They cover press/click (including multi-ref plans such as `press @e13,@e14`), longpress, `fill` (replace) vs `type` (append), focus, find, scroll (direction/top/bottom/refresh, `--until`), swipe (`--count`, `--pattern ping-pong`) and `gesture pan|fling|swipe|pinch|rotate|transform|tap|drag` (`--pointer-count`, `--hold-ms`; see `help gestures`). Device and system commands include back, home, app-switcher, keyboard, alert, clipboard, settings, orientation, lock-screen, shake, push, hardware-button, action-button, fold, tv-remote and telephony. For checks there are wait, is, get, diff and `--settle`. For scripting there are batch, replay and test (`.ad` scripts, strict Maestro YAML export; `README.md`).

**Android input [source].** It lives in `dist/src/permission-grant-state.js` and `dist/src/observation.js`, upstream [`packages/platform-android/src/automation-helper.ts`](https://github.com/callstack/agent-device/blob/v0.21.44/packages/platform-android/src/automation-helper.ts).

- Tap, key and fill first call `runAndroidAutomationHelper(…, {action:'input', …})`. That helper is the same snapshot-helper APK, which injects through `UiAutomation.injectInputEvent` ([`UiAutomationInputDispatcher.java`](https://github.com/callstack/agent-device/blob/v0.21.44/android/snapshot-helper/src/main/java/com/callstack/agentdevice/snapshothelper/UiAutomationInputDispatcher.java)).
- When the helper is unavailable, or reports `dispatched: 'no'`, input falls back to `adb shell input tap|keyevent|text`.
- A mutation that may already have been dispatched is not retried (`dist/src/automation-helper.js`).

**iOS input [docs].** iOS uses XCTest event synthesis, and private XCTest synthesis for pinch, rotate and transform (`help gestures`).

**Why this matters here.** Both paths inject input below the screen reader's gesture detection, so a `press` activates the element directly instead of moving TalkBack or VoiceOver focus. That is why this repo drives TalkBack through `scripts/talkback.sh` and the emulator console (`CLAUDE.md`). This is an inference from the injection mechanism. I did not re-test it for this note.

## 5. Entry points

| Entry point | Notes | Status |
| --- | --- | --- |
| CLI | Default, and the one used in this repo. Every call goes to the daemon. | [docs] `README.md` |
| `agent-device mcp` | stdio MCP server. Text results by default. `--structured` adds output schemas and `structuredContent`, including errors. Takes no other flags; configure it with `AGENT_DEVICE_*` env vars. Runs one `tools/call` at a time. Does **not** expose `connect`/`disconnect`. | [docs] `help mcp`, `help remote`, [llms-full.txt § MCP server](https://agent-device.dev/llms-full.txt) |
| MCP tool count | **64 tools** (63 commands + `help`), not 78. Missing as tools: `auth`, `cdp`, `connect`, `connection`, `daemon`, `device`, `disconnect`, `mcp`, `metro`, `plugins`, `prepare`, `proxy`, `react-devtools`, `takeover`, `web`. | [measured] `tools/list` from `agent-device mcp` |
| Node API | `createAgentDeviceClient()`, `startAgentDevice()` (daemon inside your process), `ensureDaemon()`, plus AI SDK and Eve integrations. | [docs] `README.md`, [Node.js API](https://agent-device.dev/docs/client-api) |
| Shared runtime | "MCP tools use the same daemon client as the CLI." | [docs] [agent-setup](https://agent-device.dev/docs/agent-setup) |

## 6. Daemon and transport

**Lifecycle.**

- There is one daemon per `AGENT_DEVICE_STATE_DIR` (default `~/.agent-device`). It writes `daemon.json`, `daemon.lock` and `daemon.log` [source: `dist/src/*.js` path helper; docs: `help proxy`].
- `daemon.json` records `port`, `httpPort` and `transport` (`socket`/`http`/`dual`, derived from which ports are open) [source: `dist/src/*.js` `publish({socketPort, httpPort…})`].
- A command auto-starts the daemon. The daemon exits after **5 minutes** idle, but only once no sessions are open, no requests are in flight and nothing is recording. `AGENT_DEVICE_DAEMON_IDLE_TIMEOUT_MS` overrides this, and `0` disables it [source: default `3e5` in `dist/src/*.js`; docs: `help physical-device`]. A warm iOS XCTest runner idles out after 5 minutes too.

**Q1: How many agent-device daemons run per machine? One, one per project, or something else?**

One per state directory. With the defaults, that means **one shared daemon per OS user**, whatever the project. It does not depend on the project or git worktree. The following exceptions start more daemons:

| Case | Daemon | Evidence |
| --- | --- | --- |
| Default: CLI, MCP server or Node client from any project | One daemon in `~/.agent-device` (or `$AGENT_DEVICE_HOME`), shared by every project and worktree that user runs | [source] `dist/src/file.js` (default home `~/.agent-device`); `--state-dir` description in `dist/src/flag-registry.js`: "defaults to ~/.agent-device for packages, or a worktree-scoped dev dir from source"; `help daemon` |
| `--state-dir <path>` or `AGENT_DEVICE_STATE_DIR` set | One more daemon for each distinct directory | [source] `dist/src/daemon-client-lifecycle.js` (`paths` come from `stateDir ?? env.AGENT_DEVICE_STATE_DIR`) |
| `replay` or `test` with no explicit state dir and no remote URL | A throwaway daemon of its own, in `$TMPDIR/agent-device-replay-daemon-*`, stopped when the run ends | [source] `dist/src/daemon-client-lifecycle.js` (`X()` matches only `replay`/`test`, which sets `ownedStateDir`); `dist/src/daemon-registration-owner.js` (`mkdtempSync(tmpdir(), 'agent-device-replay-daemon-')`) |
| Embedded via the Node API `startAgentDevice({ stateDir })` | Runs inside the caller's process. A `stateDir` is required, so it is separate from the default daemon. | [source] `dist/src/*.js` (`startAgentDevice` throws without `stateDir`) |
| Run from an agent-device source checkout (contributors) | One daemon per worktree, in a worktree-scoped dev dir | [source] `--state-dir` flag description |
| Remote (`AGENT_DEVICE_DAEMON_BASE_URL`) | No local daemon is started. Commands go over HTTP to the remote one. | [source] `dist/src/daemon-client-lifecycle.js` |

Within one state directory a lock (`daemon.lock`) and the `daemon.json` record keep it to a single daemon. A client whose version differs from the running daemon retires that daemon and starts a fresh one; it does not start a second one alongside [source: `retireIncompatibleContender` and the `incompatible` path in `dist/src/daemon-client-lifecycle.js` and `dist/src/daemon-client-ensure.js`].

Projects still stay apart inside the shared daemon. Sessions are scoped to the caller's workspace (git worktree) and platform [docs: README "How it works"; `help commands`, `--session`: "implicit default is scoped to this workspace + platform"]. Device ownership across *different* daemons uses host-global claim files in `~/.agent-device/device-claims` (`AGENT_DEVICE_CLAIMS_DIR` overrides it) [source: `dist/src/file.js`]. So a replay daemon and the default daemon cannot both take the same simulator [docs: `help workflow`, "open device claims reclaim other worktrees' warm runners"].

For this repo: every `agent-device` call from `experiments/`, from the main checkout or from any agent worktree reaches the same `~/.agent-device` daemon. The exception is `replay`/`test`, which each get their own.

**Transport [source].**

| Item | Finding | Evidence |
| --- | --- | --- |
| Client flag | `--daemon-transport auto\|socket\|http`, env `AGENT_DEVICE_DAEMON_TRANSPORT` | `dist/src/daemon-client-lifecycle.js`, `help commands` config keys |
| Spawn flag | `--daemon-server-mode socket\|http\|dual`, env `AGENT_DEVICE_DAEMON_SERVER_MODE`. Anything other than `http`/`dual` normalizes to `socket`. | `dist/src/daemon-resolution.js` |
| Socket mode | `node:net` server, `listen(0, '127.0.0.1')`, so an ephemeral **TCP** port on loopback | `dist/src/server-startup.js` |
| Socket framing | One JSON request object per line (`{token, session, command, positionals, meta…}`) and one JSON result per line. **Not JSON-RPC 2.0.** | `dist/src/server-startup.js`, `dist/src/daemon-client-transport.js` (`createConnection({host:'127.0.0.1', port})`, writes `JSON.stringify(req)+'\n'`) |
| HTTP mode | `POST /rpc` with a JSON-RPC 2.0 envelope (`jsonrpc:'2.0'`, method `agent_device.command`; also `agent_device.lease.*`, `agent_device.install_from_source`), plus `/health`, `/upload`, `/artifacts` | `dist/src/server-startup.js`, `help proxy` |
| `auto` order | Socket first when `daemon.json` says `socket`/`dual`, otherwise HTTP first | `dist/src/daemon-resolution.js` |
| Remote | `AGENT_DEVICE_DAEMON_BASE_URL` + `AGENT_DEVICE_DAEMON_AUTH_TOKEN`. Asking for socket transport with a remote base URL fails: "Remote daemon base URL only supports HTTP transport." | `dist/src/daemon-client-lifecycle.js` |
| Proxy | `agent-device proxy` starts or reuses a local HTTP daemon, binds `127.0.0.1` by default, and accepts a generated bearer token, which it swaps for the upstream daemon token | `help proxy` |

This corrects preliminary claim 6: JSON-RPC 2.0 is the HTTP envelope only. The loopback socket carries plain newline-delimited JSON.

**Isolation [docs, partly source].**

- The implicit default session is "scoped to this workspace + platform" (`help commands`, `--session`). The workspace root is the nearest ancestor that contains `.git` [source: `dist/src/*.js` helper walking up for `.git`].
- Host-global device claims (`~/.agent-device/device-claims`) stop parallel agents from taking each other's simulators and emulators (`README.md`; `device status`, `device release --stale`).

## 7. Effectiveness: CLI vs MCP vs Node API

I ran no benchmarks. The numbers below are context-size measurements, not latency measurements.

| Path | Context cost | Results | Status |
| --- | --- | --- | --- |
| CLI | No schemas up front. Top-level `agent-device help` is ~3 KB, and further help loads on demand. | Compact text; `--json`; `--level digest\|default\|full` | [measured] help size; [docs] `help commands` |
| MCP (default) | `tools/list` = 64 tools, ~131 KB JSON (very roughly 30k+ tokens at 4 bytes/token), plus ~1.9 KB of `instructions` | Compact text, no `structuredContent` | [measured] |
| MCP `--structured` | ~224 KB JSON, 38 tools with `outputSchema` | `structuredContent`, including errors | [measured] |
| Node API | No model context unless you wrap it as tools | Typed objects | [docs] |

**What the docs say.** The docs don't compare token cost.

- [agent-setup](https://agent-device.dev/docs/agent-setup) says to "Use the CLI when you want every command visible in the terminal". It recommends MCP when a client should discover the tools from chat.
- It notes that clients which defer tool schemas, such as Claude Code, load only the core loop tools up front (`open`, `snapshot`, `press`, `fill`, `back`, `wait`, `scroll`). That softens the ~131 KB figure in such clients.
- The MCP section notes that "Some local workflows are CLI-only and have no MCP tool" ([llms-full.txt](https://agent-device.dev/llms-full.txt)).

My reading is that the CLI is probably the cheapest in tokens for an agent that already has a shell. That is an inference, not a measured result.

**Transport latency [unverified].** Socket and HTTP both run on loopback locally, so the difference is probably negligible next to device operations (snapshot captures, XCTest round-trips). I did not measure it, and the docs say nothing about it. `--cost` adds `cost.wallClockMs` per command, and also `runnerRoundTrips` and `nodeCount` where they apply [source: `dist/src/*.js`]. It is the built-in way to measure.

## Corrections to the preliminary findings

1. `--json` is not a "full provider tree". `--raw` is the unclipped mode, and regular snapshots are clipped to the screen.
2. The bridge socket is an `AF_UNIX` socket inside the simulator. That detail was missing from the preliminary finding.
3. Android has no plain `uiautomator dump` fallback (confirmed absent). `android-snapshot-helper-not-current` is an install-policy error, not a channel.
4. The Android automation helper is the snapshot-helper APK itself (`injectInputEvent`). The `adb shell input` fallback is confirmed.
5. MCP exposes 64 tools, not 78. The 78 is the CLI command count.
6. The local socket transport is newline-delimited JSON, not JSON-RPC 2.0. JSON-RPC 2.0 is the HTTP `/rpc` envelope. Daemon idle exit applies only with no open sessions.
7. The docs don't claim the CLI is cheaper than MCP.

## Sources

- Installed package `agent-device@0.21.44`: `README.md`, `package.json`, `server.json`, `apple/snapshot-bridge/README.md`, `apple/snapshot-bridge/SnapshotBridge.m`, `apple/snapshot-bridge/SnapshotBridgeRuntime.m`, `apple/snapshot-bridge/LICENSE.idb`, `android/snapshot-helper/dist/*.manifest.json`, `android/ime-helper/dist/*.manifest.json`, `linux/atspi-dump.py`, `dist/src/{adapter,bridge-source,system-surface-foreground,snapshot-helper-session-lifecycle,automation-helper,automation-helper-artifact,permission-grant-state,observation,server-startup,daemon-resolution,daemon-client-lifecycle,daemon-client-transport,cli-help}.js`.
- Built-in help (0.21.44): `agent-device help`, `help commands`, `help snapshot`, `help mcp`, `help daemon`, `help proxy`, `help remote`, `help gestures`, `help accessibility`, `help physical-device` (text in `dist/src/cli-help.js`).
- Local measurement: `tools/list` from `agent-device mcp` and `agent-device mcp --structured`, read-only, no device touched.
- Upstream at tag `v0.21.44` (commit `c6483e2`): [repo](https://github.com/callstack/agent-device/tree/v0.21.44), [`apple/snapshot-bridge/README.md`](https://github.com/callstack/agent-device/blob/v0.21.44/apple/snapshot-bridge/README.md), [`packages/platform-apple/src/snapshot-source/`](https://github.com/callstack/agent-device/tree/v0.21.44/packages/platform-apple/src/snapshot-source), [`android/snapshot-helper/…/snapshothelper/`](https://github.com/callstack/agent-device/tree/v0.21.44/android/snapshot-helper/src/main/java/com/callstack/agentdevice/snapshothelper), [`packages/daemon/src/server/http/server-startup.ts`](https://github.com/callstack/agent-device/blob/v0.21.44/packages/daemon/src/server/http/server-startup.ts), [`packages/daemon-client/src/daemon-client-transport.ts`](https://github.com/callstack/agent-device/blob/v0.21.44/packages/daemon-client/src/daemon-client-transport.ts), [`packages/daemon-contracts/src/daemon-resolution.ts`](https://github.com/callstack/agent-device/blob/v0.21.44/packages/daemon-contracts/src/daemon-resolution.ts), [`src/mcp/server.ts`](https://github.com/callstack/agent-device/blob/v0.21.44/src/mcp/server.ts).
- Docs (fetched 2026-11-28, unversioned): [agent-setup](https://agent-device.dev/docs/agent-setup), [client-api](https://agent-device.dev/docs/client-api), [capabilities](https://agent-device.dev/docs/capabilities), [remote-proxy](https://agent-device.dev/docs/remote-proxy), [llms-full.txt](https://agent-device.dev/llms-full.txt).
