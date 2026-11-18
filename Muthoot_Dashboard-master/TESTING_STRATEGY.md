# Frontend testing strategy

## Safety rules

- Automated tests must not use the production `.env` values, MongoDB, MQTT broker, or real device accounts.
- Use fake users and fake API responses. For browser tests, intercept all API requests and block Socket.IO unless a test is explicitly exercising a local fake socket server.
- Never store passwords, JWTs, or production data in test fixtures or GitHub Actions secrets for frontend-only tests.

The smoke test starts Nuxt with API and socket URLs set to the unused loopback port `5999`. It only requests the frontend shell; it does not submit login data or connect to an API.

## Current checks

Run from this directory:

```powershell
npm.cmd test
npm.cmd run generate
npm.cmd run test:pwa
```

- `tests/unit/reportMessage.test.mjs` checks missing messages, existing formatting, supported color classes, HTML-looking text, and extra colons.
- `tests/smoke/frontendServer.test.mjs` starts Nuxt on a local test port and checks that it serves the frontend shell.
- `tests/smoke/generatedPwa.test.mjs` checks the generated manifest, service-worker cache rules, and test endpoint values after generation.
- The GitHub Actions workflow runs these checks and `npm run generate` on frontend changes.

## Frontend coverage to add next

### Browser integration tests

Use a browser runner with a fake API. Cover:

- Login success, incorrect password, unknown email, MFA challenge, and first-login password setup.
- API authorization headers, missing/expired tokens, and 401, 403, 404, 500, and network failure responses.
- Report rendering with HTML-like strings; confirm they remain text and never create executable elements.
- Attendance CSV success, failure, and that the token is sent in the `Authorization` header rather than the URL.
- Dashboard navigation and permission-based menu visibility with fake user roles.

### Realtime and device UI tests

Use a local fake Socket.IO server or a browser-level socket mock. Cover:

- Device status add, update, and removal events, including devices with zero, one, and sixteen zones.
- Alarm and bypass display for normal, active, unknown, and malformed values.
- Reconnect and disconnect behavior, page navigation cleanup, and duplicate event delivery.
- Task add, claim, and close events, including empty task lists and repeated events.

### Production-build smoke tests

After the browser suite is available, run the generated static frontend in CI and check:

- Login page opens and frontend assets load.
- API and socket settings point to test endpoints.
- A mocked login reaches the dashboard and a mocked API failure shows a recoverable error.
The generated PWA artifact check does not replace a browser test of service-worker updates and offline behavior. Verify those in a Cloudflare preview before rollout.

## Later backend integration phase

After frontend coverage is established, add backend tests for authentication and permissions, MongoDB behavior, MQTT payload handling, and state-changing commands. Use isolated test services or fakes; tests must not publish commands to deployed devices or write to production databases.

## Running in GitHub

Keep test files, test fixtures, configuration, and the workflow in GitHub with the application code. Keep `.env` files, credentials, and production data out of the repository. The frontend workflow uses only fake endpoints and should require no secrets.
