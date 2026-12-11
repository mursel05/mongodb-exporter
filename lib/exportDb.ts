import { MongoClient, BSON, type FindCursor } from "mongodb";
import { put, list, del, BlobNotFoundError } from "@vercel/blob";
import { Readable, pipeline } from "node:stream";
import { createGzip } from "node:zlib";

const { EJSON } = BSON;

const PREFIX = "backups/mongo/";
const KEEP_DAYS = 30;
const COMPLETE_MARKER = "_complete.json";

function dateStr(d: Date) {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

async function* toNdjson(cursor: FindCursor, onDocument: () => void) {
  for await (const doc of cursor) {
    onDocument();
    yield EJSON.stringify(doc, { relaxed: false }) + "\n";
  }
}

function gzipStream(source: AsyncIterable<string>) {
  const gzip = createGzip();
  pipeline(Readable.from(source), gzip, (err) => {
    if (err) gzip.destroy(err);
  });
  return gzip;
}

async function uploadStream(pathname: string, source: AsyncIterable<string>) {
  await put(pathname, gzipStream(source), {
    access: "private", // DB dumps must not be public
    addRandomSuffix: false,
    allowOverwrite: true, // safe re-runs on the same day
    multipart: true,
    contentType: "application/gzip",
  });
}

async function cleanupOldBackups(today: Date) {
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - (KEEP_DAYS - 1));
  const cutoffStr = dateStr(cutoff);

  const toDelete: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await list({ prefix: PREFIX, cursor });
    for (const blob of page.blobs) {
      const m = blob.pathname
        .slice(PREFIX.length)
        .match(/^(\d{4}-\d{2}-\d{2})\//);
      if (m && m[1] < cutoffStr) toDelete.push(blob.url);
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  for (let i = 0; i < toDelete.length; i += 100) {
    await del(toDelete.slice(i, i + 100));
  }
  console.log(
    `Retention: deleted ${toDelete.length} blobs older than ${cutoffStr}`,
  );
}

export async function runExportDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  const now = new Date();
  const day = dateStr(now);
  const client = new MongoClient(uri);

  try {
    await client.connect();
    const db = client.db();
    const markerPath = `${PREFIX}${day}/${COMPLETE_MARKER}`;
    await del(markerPath).catch((err: unknown) => {
      if (!(err instanceof BlobNotFoundError)) throw err;
    });

    const collections = (
      await db
        .listCollections({ type: "collection" }, { nameOnly: true })
        .toArray()
    )
      .map((c) => c.name)
      .filter((n) => !n.startsWith("system."));

    const exported: { name: string; documents: number }[] = [];

    for (const name of collections) {
      const col = db.collection(name);
      const base = `${PREFIX}${day}/${name}`;
      let documents = 0;

      await uploadStream(
        `${base}.ndjson.gz`,
        toNdjson(col.find({}, { batchSize: 1000 }), () => {
          documents++;
        }),
      );

      const indexes = await col.indexes();
      await uploadStream(
        `${base}.indexes.json.gz`,
        (async function* () {
          yield EJSON.stringify(indexes, { relaxed: false });
        })(),
      );

      exported.push({ name, documents });
      console.log(`Exported ${name} (${documents} documents)`);
    }

    await put(
      markerPath,
      JSON.stringify({
        database: db.databaseName,
        startedAt: now.toISOString(),
        finishedAt: new Date().toISOString(),
        collections: exported,
      }),
      {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
      },
    );
    console.log(
      `Export of "${db.databaseName}" complete: ${exported.length} collections`,
    );

    // Only prune after a fully successful export, so a failed run never shrinks your history.
    await cleanupOldBackups(now);
  } finally {
    await client.close();
  }
}
