# HSD Dashboard access

## Daily use

- Sign in with the existing dashboard password. **Forgot password?** sends a Firebase reset link. Resetting a password preserves account status.
- A new colleague chooses **Request access** and verifies the email address. An unexpired invitation grants access immediately. Otherwise a request appears under **Administration → Access Requests**. Leave the page open for automatic entry or sign in later.
- The owner and verified approvers can select **Grant access**, choose one or more entries or type an address, then **Preapprove**. Share the instructions using **Open email draft** or **Copy invitation**. Invitations last seven days. Editing a directory record never grants access. If the linked address changes, the new user needs review.
- A badge shows pending requests. Check the verified email before approving. Use the confirmation draft if the new user needs an email. Only verification and password resets send automatically. No outbound email service or domain is required.
- The owner and verified approvers with user management can open **Administration → Access Requests → Current users**. Choose **Remove access** next to a name and confirm. To undo it, expand **Removed users** and choose **Restore access**. Department records stay intact. Removing access cancels open invitations from that user and clears any special privileges. Restoring access brings back regular editing only.
- The owner is protected. Removing your own access requires an extra confirmation. Only the owner can manage permissions in **Administration → Accounts**. On an approver’s row, choose **Allow user management** or **Limit to approvals**. Standard approvers can still invite and approve, but cannot list or change existing accounts. The owner also handles new outside addresses, previous logins, declines and approver assignments.

## Email links

Firebase sends verification and password reset messages. Set the email action URL in Firebase Authentication to `https://faculty-schedules.vercel.app/account/action` only after the route is deployed and verified. Previously issued links can still use Firebase’s hosted page. The dashboard verifies each one-time code with Firebase, ignores emailed redirects and returns users to the dashboard. An email check alone never approves a pending account.

Both server endpoints check that Firebase accepts the configured service account when they receive a GET. A 503 means the release is unhealthy even if the login screen loads. Compare the production-only Vercel setting with the current service account for this project without printing its value. After replacing a stale credential, redeploy and recheck both endpoints. Never send or commit the key.

## Enforcement

`src/main.jsx` gates application providers. The client listens to its own account and receives a minimal live list from `accessRequests` and `accessInvites` when permitted. App data uses the existing Firestore connection.

The Vercel function `api/access.js` authenticates the Firebase ID token. `server/access.js` validates the current identity and reads the actor's active grant inside each transaction. Only this service changes account state. Profile activity and welcome dismissal remain self-writable. Owner identity is pinned in `src/utils/owner.js` and `firestore.rules`. New accounts require matching verified email. Existing active accounts keep access while they verify. Delegates must verify before using their grant.

The access API lists current and disabled members only for the owner or a verified approver with the separate `accessManager` permission. It returns names, email addresses, status and opaque identifiers for the selected account and revision. Every update rechecks authorization and the target account. Old logins, declined requests, activity, approval grants and history are excluded. Firestore profile reads stay restricted to the account holder and owner.

The private decision history and previous access records live in `accessHistory` and `accessArchive`. Only the owner can read them. Previous Firebase logins without a profile are held for review in `accessHolds`. They remain inactive. General Recent Changes continues to show department edits.

## Shared operations

The existing Vercel project also serves `api/operations.js`. It shares the Firebase credential and identity checks with the access handler. All approved staff can book and cancel rooms, manage unlinked programs and move spaces. The booking transaction checks the date in Central time and serializes overlapping requests for the same room and day. Direct reservation writes and program deletion from the browser are blocked.

- A room move updates meeting assignments, office references and bookings together. For a space with sensor history or a floor plan marker, preserve the original and add a new room.
- Only the owner gets rare repair controls. The semester import review reports counts. Removal stays disabled because a single-semester reference is not evidence of disuse. Delete room temperature data only through the owner operation. The operation stops on ambiguous device history or missing dates, and refuses oversized writes instead of leaving a partial deletion.
- Import rollback requires the affected fields to still match the committed version. If the preview or data changed, compare the records before generating a new preview. Approval of a schedule edit never implies permission to erase meetings hidden by a filter.

## Local verification

Use Node 22+, Java 21+ and Playwright Chromium. Run `npm ci` and, if needed, `npx playwright install chromium`. In separate terminals start:

```sh
npm run emulators -- --project demo-faculty-schedules
VITE_USE_EMULATORS=true npm run dev -- --host 127.0.0.1 --strictPort
```

With both running, run these in sequence. Tests use synthetic identities and an emulator mailbox. They reseed the demo owner. The upgrade check loads the previous rules from Git.

```sh
node scripts/test-firestore-rules.mjs
npm run test:access
npm run test:operations
npm run test:onboarding
npm run test:dashboard
npm run lint
npm run build
npm test -- --run
```

## First release

Run from the tested checkout. Vercel uses `FIREBASE_SERVICE_ACCOUNT_JSON` in production only. The administrative release tool reads the ignored local Firebase service account file. Keep credentials outside Git and the client bundle.

1. Set `APPROVER_EMAIL` to the verified existing account address chosen by the owner. Run `node scripts/release-access.mjs "$APPROVER_EMAIL"` in read-only mode. Check the active, disabled, unpaired and archive counts. Defer while `recentUsers` is nonzero. This checks sign-in profile and presence updates over ten minutes.
2. Push the tested commit to main after hours. Verify Vercel deployed that revision to `faculty-schedules.vercel.app`, the login page includes Request access and Forgot password, and both `/api/access` and `/api/operations` return 204 on GET. An unauthenticated POST must return 401 for each. Do not change Firebase if the new handler is unavailable.
3. Run `node scripts/release-access.mjs "$APPROVER_EMAIL" --apply`. This appends the production domain to the Firebase action-link allowlist, publishes the tested rules and verifies their source. The migration copies and verifies each private record before removing the original using a version precondition. It holds prior logins, repairs placeholder names and assigns the initial grant once. It never deletes authentication identities or sends email.
4. Repeat the read-only check. Confirm matching active and disabled counts, zero remaining records to archive, migration complete, domain present, current rules and grant assigned. Verify the public site again. Test signups only in the emulators.

On failure, check the completed steps before retrying. Archive copies and the bootstrap marker make retries safe. Retain the previous deployment and ruleset IDs. If the API fails before the rules change, restore the last working web release. After migration, preserve private records and the protected account rules. Fix forward with a compatible handler and client.
