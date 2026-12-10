# Railway Web Deployment

The Expo mobile app also exports as a browser presentation for stakeholders.
Android and iOS remain supported from the same codebase.

## SDK and local setup

This project uses Expo SDK 58, React Native 0.88, and React 19.3. Use Node.js
22.13 or newer on the 22 line, 24.3 or newer on the 24 line, or Node.js 26.
Install dependencies with `npm ci`.

`npm install` and `npm ci` apply the patch in
`patches/@expo+metro-file-map+58.0.7.patch`. On Windows, OneDrive can report
regular files as symbolic links in directory listings, preventing Metro from
resolving installed dependencies. The patch checks those entries with `lstat`
in both Metro crawlers. Review and remove it when upgrading the file-map
package to a version that handles these files correctly. Keep install scripts
enabled so the patch is applied.

Start locally with `npm run web`, or use `npm start -- --tunnel` for a phone.
SDK 58's default tunnel requires an Expo account; sign in with `npx expo login`.
Use an SDK 58-compatible Expo Go app or rebuild your development client after
upgrading.

## Railway

1. Push this project to a GitHub repository.
2. In Railway, create a project and choose **Deploy from GitHub repo**.
3. Select this repository. Railway reads `railway.json` automatically.
4. Add the two variables from `.env.example` using the official Supabase
   project's URL and publishable key. Never add a database password or a
   service-role key to the app or Railway.
5. After the first deployment succeeds, open **Settings > Networking** and
   generate a public domain.

Railway runs:

```text
npm run build:web
npm run start:web
```

Required Railway variables:

```text
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Railway and EAS builds require both variables. The Expo build rejects privileged
keys before it exports the app. Leave both variables unset for a local sandbox.

## Supabase authentication redirects

In **Supabase > Authentication > URL Configuration**:

1. Set the Site URL to the stable Railway HTTPS domain.
2. Add the exact Railway app URL with its trailing `/` to the redirect allow list.
3. Remove the retired Expo preview redirect after testing the production URL.
   New mobile confirmation and recovery emails open the Railway HTTPS app in
   the browser. After confirming or resetting a password, users sign in to the
   installed app. Verify this on signed iOS and Android builds before release.

Do not use `localhost` as the production Site URL. Localhost is only suitable
for browser testing on the same computer.

In **Authentication > Sign In / Providers > Email**, match the app's minimum
password length of 12. Test confirmation, password change, and recovery on a
separate Supabase project before turning on Secure password change and Require
current password in production. Bot protection also needs a working CAPTCHA
integration and coverage for registration, sign-in, and recovery before it is
enabled.

The app can render a Cloudflare Turnstile challenge on the web and in the native
app. Configure a public `EXPO_PUBLIC_TURNSTILE_SITE_KEY` in Railway and EAS. Give
the Turnstile widget the Railway hostname, plus a separate hostname and key for
staging. Configure the matching secret only in Supabase Auth Attack Protection.
For native staging builds, set `EXPO_PUBLIC_AUTH_WEB_ORIGIN` to the staging HTTPS
app that is connected to staging Supabase. Allow that exact URL in staging Auth.
The staging web server's `connect-src` policy must allow its Supabase API host.
Deploy the updated clients before activating CAPTCHA. Test signup, verification
resend, sign-in, password reset, password change, and account deletion on the web
and both signed mobile builds. Existing clients need the update before they can
send a CAPTCHA token.

## GitHub and Railway checks

Run the **Release checks** workflow on a pull request to `main`. Require pull
request review and the **Validate app** status check on `main` after GitHub has
recorded a successful run. Enable **Wait for CI** on the production Railway
service after the workflow is available on the deployment branch.

## Local Production Check

```powershell
npm run build:web
npx serve dist -l 4173 -c ../serve.json
```

Open `http://localhost:4173`.

## Shared Data

Accounts and shared workspace state use Supabase when the two public variables
are configured. The mobile app stores Supabase sessions in Expo SecureStore and
migrates existing mobile sessions when users next open the app. Signing out
clears a confirmed synced workspace cache and keeps edits that still need to sync.
While the app is open, it checks for newer workspace changes and retries pending
saves automatically. Reopening the app or reconnecting also checks for changes.
Overlapping edits to the same item remain available for review.

Apply the SQL files in `supabase/migrations` in timestamp order. The workspace
hardening migration validates saves and removes personal account fields from
shared workspace snapshots. Verify that instructors in the same workspace can
read and update it and that an account outside the workspace has access only to
its own workspace.

Release the app version that prompts for the current password on account deletion
before applying `202612080001_restrict_workspace_endpoints.sql`. The migration
requires a current session and a verified email for workspace access. Password
recovery sessions can reset credentials without accessing workspace data. Account
deletion also requires a password sign-in from the last five minutes. Keep
`app_private` out of the Supabase Data API's exposed schemas. After applying the
migration, test workspace sync and account deletion with disposable accounts.

Apply `202612090001_protect_workspace_saves_and_ownership.sql` after the session
guard. It validates shared workspace details on every save, enforces an 8 MB sync
limit, and keeps one prior valid revision when shared data changes. Failed or
stale writes leave the online data and the retained revision intact. Run
`npm run test:workspace` to check migrations, recovery copies, owner changes,
and invite expiry. Active invites are capped at seven days.

A database administrator can recover the earlier revision from
`app_private.workspace_previous_state` by workspace ID. Confirm which revision
to restore with the workspace owner. Restore it in a transaction that updates
only the expected current revision, increments that revision, and updates
`updated_at`. A revision mismatch means someone has saved in the meantime.

After this update, users with unsynced edits from an older app version need to
connect once so Supabase can confirm the workspace and associate those edits with
their account. Test recovery links on the web and installed phones after rollout.
