# mongodb-exporter

Daily MongoDB backup, run by GitHub Actions (`.github/workflows/backup.yml`) at 22:00 UTC.

1. `mongodump --archive --gzip` creates one archive of the database.
2. The archive is restored into a throwaway MongoDB container, and every collection's document count is checked against what `mongodump` reported. The run fails if anything is missing.
3. The verified archive is uploaded to a private Vercel Blob store as `backups/mongo/YYYY-MM-DD.archive.gz`.
4. Backups older than 30 days are deleted, only after a successful run.

## Secrets

Set in the repository's Actions secrets:

| Secret | Purpose |
| --- | --- |
| `MONGODB_URI` | Connection string of the database to back up |
| `BLOB_READ_WRITE_TOKEN` | Read/write token of the Vercel Blob store |

## Run manually

```bash
gh workflow run backup.yml -R mursel05/mongodb-exporter
```

## Restore

Download the archive from the Blob store, then:

```bash
mongorestore --uri="<target-uri>" --archive=YYYY-MM-DD.archive.gz --gzip --drop
```

`--drop` replaces existing collections in the target. Restore into a new or empty database first if you only want to inspect a backup.
