# Claude Code effort readback on macOS

- **VERIFIED — installed runtime.** The running Ducter helper and desktop bundle were 0.1.151 (helper commit `32f27be`, darwin-arm64) on Apple M3 Max. The shell's installed Claude Code was 2.1.334. The matching Ducter revision pins OAR 0.141.3 in `bun.lock`. The executable selected by the historical child was not independently recorded.
- **VERIFIED — task Log.** Four startup attempts on December 3 ended at 10:55:11, 10:57:03, 11:11:51 and 11:15:22 (Shanghai time) with `claude did not answer get_settings within 30000 ms, so effort high cannot be confirmed`. Each attempt took about 84–85 seconds from the preceding task event. The latest error and state events were 123238 and 123239. The observed local app, helper and worker text logs had no match for that exact timeout fragment.
- **DOCUMENTED — startup gate.** [Ducter's runner](../packages/runner/src/oar.ts) passes the requested effort into OAR. The published OAR 0.141.3 implementation in `dist/runtimes/claude/{open-settings,effort}.js` checks `response.applied.effort` before a turn, uses a 30-second readback deadline, and stops the startup child on failure. The resume path checks `initialize` first. The error establishes a missing matching response by the deadline, with the requested effort unconfirmed.
- **VERIFIED — isolated control requests.** In a temporary project and Claude config directory, Claude Code was started with stream JSON, explicit `--effort high`, hooks disabled, empty strict MCP config and no session persistence. No user frame was sent. Only status, timing and the allowlisted effort value were emitted.

| Model alias | Settings as first request | Settings after successful initialize |
| --- | --- | --- |
| Opus | 0.435 s, `high` | 0.004 s, `high` (initialize 0.541 s) |
| Sonnet | 0.444 s, `high` | 0.006 s, `high` (initialize 0.529 s) |

## Implications for Ducter

**INFERRED.** The local CLI can answer the settings request with Opus and high. The repeatable evidence is limited to the original task's Ducter launches. The isolated control does not reproduce Ducter's child environment, real MCP/hook initialization or native session resume, so it cannot distinguish a session-specific problem from a shared Ducter launch problem. It also does not test model inference.

For the smallest recovery attempt, use the existing task's retry once with Opus and high. If the same timeout recurs, preserve that session and compare a fresh Ducter launch with the same settings using a settings-only diagnostic, with no task prompt. If both fail, inspect the shared launch environment and handshake. If only resume fails, inspect the resume path. The original task was not retried during this investigation.
