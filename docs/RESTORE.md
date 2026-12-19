# Restoring a Supabase backup

This procedure restores the app tables in a backup JSON file to a newly migrated Supabase project. It preserves row IDs and timestamps, including contact reply links and RAG question IDs. Use an isolated target. A retry overwrites rows with matching IDs.

## Export the source project

Set the source credentials in a trusted shell. Pause content edits during the export. The script reads tables separately and cannot guarantee a single point-in-time snapshot.

For a local-only export, run:

```powershell
node scripts/backup-export.mjs --no-upload
```

The default export writes to `backups/`. If you upload the export, migration `028` creates a private `backups` bucket that accepts JSON files up to 50 MiB. Keep another copy outside this Supabase project.

## Prepare the target

1. Create a new Supabase project and apply migrations `001` through `028` in order.
2. Keep the project's tables empty. Do not create the replacement admin account yet.
3. Copy the backup JSON file to a private machine or encrypted storage. Backups contain contact and analytics data.
4. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in your shell. Do not paste the service key into chat, a ticket, or a command that will be saved in shell history.

## Check and restore

Run a dry check first. It verifies the restore header through the read-only RPC added in 028, then compares IDs without writing. Confirm the printed target reference.

```powershell
node scripts/backup-restore.mjs .\backups\backup-<timestamp>.json
```

The tool refuses incomplete backups and targets that contain rows whose IDs are absent from the file. After confirming the target project, run:

```powershell
node scripts/backup-restore.mjs .\backups\backup-<timestamp>.json --apply --confirm-project-ref <project-ref>
```

Replace `<project-ref>` with the value before `.supabase.co` in `SUPABASE_URL`. The tool preflights every table before writing, restores tables in foreign-key order, and upserts by primary key. If a restore stops partway through, fix the reported issue and rerun the same command. Existing IDs must still be a subset of the backup.

The service role key is read from the environment and is never printed. Clear it when finished:

```powershell
Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY
Remove-Item Env:SUPABASE_URL
```

## Finish the recovery

The restore tool skips `admin_users` because Supabase Auth users and passwords are not in the backup. Create the owner account in the target project's Auth settings, then add that new user ID to `public.admin_users` using the Supabase SQL Editor. Do not reuse an old user ID unless that Auth user exists in the target.

Storage files are not in the JSON backup. Re-upload the CV and project images from your separate file copy. Update absolute Storage URLs in the restored settings and projects to point to the replacement project. Verify the CV and both language versions of the gallery. Reconfigure app secrets and Netlify settings in their respective secret stores.

The restore helper resets the `rag_chunks` and `rag_questions` identity sequences after import. Migration `028` allows the service-role restore to keep the backed-up IDs, timestamps, and contact statuses while regular app requests keep their server-generated fields.
