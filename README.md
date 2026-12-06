# AegisGrid: Decoupled Incident Telemetry & Alert System

![CI](https://github.com/<your-username>/aegisgrid-edp-lab/actions/workflows/ci.yml/badge.svg)

IT 307 / 307L Event-Driven Programming, Module IV capstone lab.
Field sensors send telemetry to a Node.js ingestion broker, and an operator dashboard shows live incident alerts. Every layer talks through events, so no component holds a direct reference to another.

## Architecture

```
 CLIENT (browser)                                   SERVER (Node.js)
 ------------------------------------------         ---------------------------------
 index.html                                         sensors --packet--> TelemetryBroker
   |  buttons call                                                        (EventEmitter)
   v                                                    |  validate
 AlertStateModel (EventTarget)                          |-- invalid --> 'error'  --> default handler
   |  dispatchEvent(CustomEvent)                        |-- >= limit --> 'telemetry:critical'
   |   'alert:triggered' / 'alert:resolved'             |                   |
   v                                                    |                   +--> forwardPacket()
 IncidentWidget (view)                                  |                         fetch POST
   |  createElement + textContent only                  |                         |-> 'forward:ok'
   v                                                    |                         '-> 'forward:failed'
 live region: role="alert" | role="status"             '-- <  limit --> 'telemetry:normal'
```

The client model has zero DOM references. The widget is the only piece that touches the DOM, and it can be destroyed cleanly.

## Event topic contract

| Topic | Emitter | Payload | When |
|---|---|---|---|
| `alert:triggered` | `AlertStateModel` (CustomEvent, bubbles) | `detail: { incidentId, severity, message, timestamp }` | `triggerAlert()` called |
| `alert:resolved` | `AlertStateModel` (CustomEvent, bubbles) | `detail: { incidentId, timestamp }` | `resolveAlert()` on an active incident |
| `error` | `TelemetryBroker` | `TypeError` with a descriptive message | Invalid packet (needs a listener, or Node throws) |
| `telemetry:critical` | `TelemetryBroker` | `{ sensorId, reading, unit, receivedAt }` | Valid packet with `reading >= criticalThreshold` |
| `telemetry:normal` | `TelemetryBroker` | `{ sensorId, reading, unit, receivedAt }` | Valid packet below the threshold |
| `forward:ok` | `TelemetryBroker` | `(packet, httpStatus)` | Forward returned HTTP 2xx |
| `forward:failed` | `TelemetryBroker` | `(Error, packet)` | HTTP error or network failure |

Event names for the client live in the frozen `EVENTS` constant so typos fail loudly.

## Memory lifecycle rules

- `IncidentWidget` caches bound handlers once (`this._onAlert`, `this._onResolved`, `this._onDismiss`) and removes them with the exact same references.
- The dismiss button uses `{ once: true }`.
- `destroy()` removes listeners, removes the DOM node, and sets references to `null`.
- `TelemetryBroker.shutdown()` uses `.off()` and `.removeAllListeners()`.

## Accessibility and security

- All dynamic strings use `textContent`. `innerHTML` is never used, and the test DOM throws if it is touched.
- The live region switches between `role="alert"` (critical) and `role="status"` (resolved), per WCAG 4.1.3.
- Every control is a native `<button>`, operable with Enter and Space (WCAG 2.1.1), at least 44 px tall (WCAG 2.5.8) with a visible focus ring.

## Local setup

Requires Node.js 20 or newer. There are no dependencies to install.

```bash
npm test          # runs node --test (native node:test, no frameworks)
npm start         # demo run of the broker
```

To view the dashboard, serve the client folder over HTTP (ES modules do not load from `file://`):

```bash
python3 -m http.server 8080 --directory src/client
# then open http://localhost:8080
```

## Git workflow

`main` is protected (Settings > Branches > require a pull request and passing CI). Work in short-lived branches and merge through Pull Requests:

```bash
git init -b main
git add README.md package.json .gitignore && git commit -m "chore: scaffold project"
git remote add origin https://github.com/<your-username>/aegisgrid-edp-lab.git
git push -u origin main

git switch -c feat/custom-events
git add src/client/AlertStateModel.js src/client/IncidentWidget.js src/client/index.html tests/helpers tests/client-events.test.js
git commit -m "feat(client): add EventTarget alert model and accessible widget"
git push -u origin feat/custom-events          # open PR -> merge

git switch main && git pull && git switch -c feat/telemetry-broker
git add src/server/TelemetryBroker.js
git commit -m "feat(server): add EventEmitter telemetry broker with shutdown cleanup"
git push -u origin feat/telemetry-broker       # open PR -> merge

git switch main && git pull && git switch -c feat/async-tests
git add tests/telemetry.test.js .github/workflows/ci.yml
git commit -m "test: add async node:test suite and CI workflow"
git push -u origin feat/async-tests            # open PR -> merge
```

Replace `<your-username>` in the badge URL above after creating the repository.

## Project layout

```
aegisgrid-edp-lab/
├── .github/workflows/ci.yml
├── src/
│   ├── client/ (AlertStateModel.js, IncidentWidget.js, index.html)
│   └── server/ (TelemetryBroker.js)
├── tests/ (telemetry.test.js, client-events.test.js, helpers/fakeDom.js)
├── README.md
└── package.json
```
