# Account and workspace sync

Open Settings → Account & sync. Sign in with a password or request a sign-in email and paste its link or code into Base. Existing accounts can add or change a password under Set password. New password accounts confirm their email once. Enable sync for the workspace you want to upload. On another device, sign in with the same email and open the workspace under Cloud workspaces.

- The active workspace syncs while Base is visible, when the window gains focus, and shortly after edits. Local editing continues offline. Pause stops sync for that workspace on this device. Signing out leaves downloaded data on the device.
- Synced workspaces include active and trashed records, files and private journal entries. Postgres and the private Storage bucket enforce account ownership. Sync is encrypted in transit. The cloud service can read the content.
- Changes on different records merge automatically. For conflicting edits to the same record, pick a version. Base backs up both workspace versions locally before resolving the conflict.
- Device settings, backups, activity logs and page version history are stored locally. Sync is per account and does not provide team collaboration.

## Configure a build

1. Create a Supabase Free project. Apply the SQL in [the migration](../supabase/migrations/20261130000000_workspace_sync.sql) once using the SQL editor or the Supabase CLI. The schema uses row-level security and a private file bucket.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the hosted project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to the publishable key (or legacy anon key). Always keep service-role keys out of Vite variables and build artifacts.
3. Build the app. A build with the variables omitted stays local-only.
4. For public sign-up, connect an SMTP provider in Supabase Auth. The default sender is limited to organization team addresses and has a strict send limit. Base accepts the default link or a template containing the one-time code.

The pilot uses workspace snapshots with optimistic revision checks. A revision change pulls the snapshot once, and an edit batch uploads the latest snapshot. Large workspaces and files count toward the project's database, storage and transfer limits. See [Supabase pricing](https://supabase.com/pricing) and [SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp).
