# Hub and vertical access

Implemented locally on 25 November 2026. This document describes the feature branch, not a production deployment.

## Access model

Existing roles decide which actions a user can perform. The new `auth.access` field decides which branches/devices those actions apply to. Both checks must pass. The existing Administrator permission (used by Super Admin) always grants all data access. A role's display name alone does not grant access.

```json
{
  "allHubs": false,
  "hubs": [
    { "hub": "KOCHI", "allVerticals": false, "verticals": ["MFIN", "Nidhi"] },
    { "hub": "BANGALORE", "allVerticals": false, "verticals": ["MVAFL"] }
  ]
}
```

This grants KOCHI/MFIN, KOCHI/Nidhi and BANGALORE/MVAFL. It does not grant BANGALORE/MFIN. For non-Super-Admin users, empty grants give no access, and missing or malformed stored assignments also give no access. Super Admin remains unrestricted even without stored assignments. `allHubs: true` requires an empty hubs array. An `allVerticals: true` hub requires an empty verticals array and explicitly includes future verticals in that hub.

User/role administration and global category edits require the existing Administrator permission. That permission always implies all hubs, verticals, branches and devices. Users without it cannot administer accounts/roles/categories, even if their role label contains the word Admin. Ordinary users with explicit all-hub grants retain only their role's operational permissions. A central administrator cannot remove their own central access or Administrator permission in enforce mode; use a second central administrator.

Hub and vertical labels use the existing exact catalog strings, not new IDs. Branch registration must choose existing labels. Referenced hub/vertical categories cannot be deleted, and case-insensitive duplicates cannot be added through the category APIs. No rename endpoint is introduced. Do not rename/reuse these labels through direct database writes; a coordinated migration would be needed to rename them safely.

## Enforcement

The backend reads the current user and role from MongoDB on every authenticated request/connection. A stale role in a signed token is not authoritative. Deleted accounts are rejected. Database verification failures return 503 rather than bypassing access checks.

Device ownership uses the registered device's Branch_Code and the current branch's Hub and Vertical. It does not trust ownership fields in MQTT messages, browser filters or cached buffer metadata. Unregistered/unmapped devices are central-only. Historical data is restricted according to current device/branch assignment, consistent with the existing report joins; this is not event-time hub ownership.

Status lists/details, master records, task/backlog reads and mutations, notifications, offline charts, diagnostic captures, history/attendance reports, counters and exports are restricted. Filters precede pagination/counts. Individual device routes enforce scope even when requested directly. Metadata edits check old and proposed ownership. Scoped users cannot claim an unregistered device or move a device out of their grants.

Live data, notifications and task events use server-controlled Socket.IO rooms for each permitted hub/vertical pair. Rooms also require ViewStatus permission. All-hub and whole-hub grants are explicit. All socket broadcasts containing device/task data go through the scoped event service. Unknown ownership is sent only to permitted all-hub viewers. Lookup failures withhold events.

Permission and registry API writes pause application event delivery until their handlers finish, including when the browser aborts a pending request. Overlapping writes are coalesced before connected sessions are checked again. Each session's current role permissions, hub/vertical grants and permitted branch/device identities are compared with its connection snapshot. Unchanged sessions stay connected; changed sessions receive `accessChanged` and disconnect before event delivery resumes. A name-only edit or unchanged assignment does not refresh other accounts. Super Admin retains automatic full access.

The updated frontend immediately hides/unmounts the old dashboard, preserves its existing JWT, and reloads the current page. Before mounting dashboard components it requests the non-cacheable `GET /api/session` endpoint to load current account details and permissions. New sockets use fresh server-side authorization. Each connection supplies an access-version digest, so reconnecting after a missed edit event also refreshes stale pages. Affected users see a brief page refresh, not a forced sign-in; unsaved form entries can be lost. Authentication expiry, an invalid token or account deletion returns to login. Temporary verification failures stop uncertain subscriptions and show a retry/error state without deleting a valid token. An account with an invalid role is denied access rather than treated as a network success.

Hardware MQTT connections are unaffected. Requests already authorised/in flight may finish; access changes affect subsequent requests and socket delivery. Previously downloaded information cannot be revoked. Direct database changes do not invoke the API write boundary; socket reauthorization occurs on reconnect. Manage live assignments through the application API.

Socket tokens must have an expiry, and sockets disconnect when it expires. This implementation targets the current single backend process. Multiple backend workers would require coordinated room/session invalidation before scaling out.

### Session-refresh deployment order

Deploy the backend first and verify the authenticated `/api/session` endpoint, then deploy the frontend. The updated frontend requires this endpoint; it must not be deployed against the old backend. Older frontend sessions remain compatible with the new backend but still sign out if their own access changes. For rollback, restore the older frontend before removing the session endpoint from the backend. This change does not require a schema migration, environment-variable change, dependency upgrade, broker restart or firmware update. JWT lifetime remains seven days; refreshing a page does not extend it.

For browser acceptance, use separate Super Admin and restricted test sessions: change only the restricted account's grant, confirm only that page refreshes and remains signed in, and verify revoked device/report access is denied. Repeat a name-only save to confirm neither session refreshes. Disconnect a restricted session, change its assignment through Admin, then reconnect and confirm the page refreshes with current access. Use synthetic/staging records or deliberate administrator changes; automated tests never modify production assignments.

## Configuration and staged rollout

`ACCESS_CONTROL_MODE=enforce` is the default, including when the variable is absent. Super Admin retains automatic full access in either mode. `ACCESS_CONTROL_MODE=prepare` is a temporary rollout setting: it saves assignments but continues giving authenticated users broad device scope. **Prepare mode is not isolation.** Invalid mode values stop startup.

1. Back up the user records and record the currently running backend/frontend commits and PM2 configuration.
2. Validate catalog spelling and device-to-branch mappings. Resolve missing Hub/Vertical fields and duplicate branch/device identities before cutover. A missing mapping deliberately hides a device from restricted users.
3. Deploy the new backend with ACCESS_CONTROL_MODE=prepare explicitly set in its production environment. Deploy the matching frontend via a preview first, then the administration screen when ready. Do not change production MongoDB/MQTT addresses.
4. Use an existing Administrator account to open Admin -> Users and assign access. Super Admin already has automatic full access; assign all other users their hub/vertical pairs. With the updated frontend/backend, affected sessions refresh without losing a valid login; unchanged sessions stay connected. Older frontend versions still sign affected users out until updated.
5. Update operational roles: BypassZone is a new independent permission, using the next free bit (32768). All existing permission bits are unchanged. Assign it explicitly where bypass control is intended. Mode changes and network-password reads now enforce their existing ChangeMode and NetworkPassword permissions on the backend.
6. Check account assignments and preview results with separate central, KOCHI and BANGALORE accounts. Confirm forbidden combinations through direct requests, socket delivery, exports and controls, not just visible dropdowns. Check that users with no assignments see no devices in enforce mode.
7. Set ACCESS_CONTROL_MODE=enforce and restart the backend process during the planned backend cutover. Device MQTT broker/firmware changes and EC2 reboots are not required. Confirm the production acceptance checks before declaring the feature active.

Adding fields does not break the old backend, but **rolling back to the old backend restores its unrestricted device APIs and broadcasts**. A frontend rollback alone must not disable backend enforcement. Existing user edits that omit access preserve assignments; a new account without access defaults to none.

## Local verification

Use the feature checkout's dependencies, without copying a production .env or starting its live backend for these tests. Node 22.23.4 or newer supported by the project is required for the integration runner's experimental module-mocking API.

```powershell
cd Muthoot_Dashboard-master
npm ci
npm run test:unit

cd ../Muthoot-Backend-main
npm ci
npm run test:ci
```

The backend integration suite uses real loopback Express and Socket.IO servers with synthetic repositories and a stub broker. It never imports the production MongoDB/MQTT connectors. It checks the pairing rule, forged token roles, direct resource IDs, commands, scope before pagination/counts/exports, diagnostics, invalid grants, preparation mode, deleted/missing access, lookup failures, socket routing and assignment revocation. The frontend tests compile the actual AccessPicker component, exercise its emitted values, and render its empty/all states.

These tests do not replace a real MongoDB staging/backup validation or an authenticated browser acceptance run. No production-connected mutation tests should be run as part of automated CI.

## Confirming which local checkout is running

Stop both existing local frontend/backend terminals with Ctrl+C before launching the feature checkout. Start `D:/Arduino_Sketches/june2026/old_code/Dashboard-access-control/run-local.cmd`. The local launcher prints its checkout and branch and refuses to start when ports 3000 or 5002 are already occupied. It is local-only and ignored by Git.

For an ordinary user, Add/Edit User must display a Device access section below the role/password fields. For Super Admin it displays an automatic-full-access notice. In browser DevTools, the served `/_nuxt/components/Users/ModalUser.vue` should reference Dashboard-access-control. The authenticated GET /api/users/access-options must return statusCode 200 for Super Admin, and mode enforce when validating restrictions. A 404 usually means the older backend is running; 403 means the current account lacks the Administrator permission. Do not share Authorization headers or tokens.

Validate with two separate browser sessions: Super Admin sees all branches/devices; a test user sees only their explicitly selected hub/vertical combinations. Opening another hub's device directly must be denied, and its socket events must not arrive. Role action permissions still apply. Assignments edited using local production connection settings are real writes to that configured database.
