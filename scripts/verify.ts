import { readFile } from "node:fs/promises";
import { MongoClient } from "mongodb";

const DUMPED_LINE = /done dumping `?([^.\s`]+)\.([^\s`]+)`? \((\d+) documents?\)/g;

const [logFile] = process.argv.slice(2);
if (!logFile) throw new Error("Usage: verify.ts <mongodump-log>");

const restoreUri = process.env.RESTORE_URI ?? "mongodb://localhost:27017";
const log = await readFile(logFile, "utf8");
const expected = [...log.matchAll(DUMPED_LINE)].map(([, db, collection, count]) => ({
  db,
  collection,
  count: Number(count),
}));

if (expected.length === 0) {
  throw new Error("mongodump reported no collections; refusing to treat this as a valid backup");
}

const client = new MongoClient(restoreUri);
const mismatches: string[] = [];

try {
  await client.connect();
  for (const { db, collection, count } of expected) {
    const restored = await client.db(db).collection(collection).countDocuments();
    const status = restored === count ? "ok" : "MISMATCH";
    console.log(`${status} ${db}.${collection}: dumped ${count}, restored ${restored}`);
    if (restored !== count) mismatches.push(`${db}.${collection}`);
  }
} finally {
  await client.close();
}

if (mismatches.length > 0) {
  throw new Error(`Restore verification failed for: ${mismatches.join(", ")}`);
}

console.log(`Verified ${expected.length} collections`);
