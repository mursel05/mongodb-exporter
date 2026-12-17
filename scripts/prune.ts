import { del, list } from "@vercel/blob";

const PREFIX = "backups/mongo/";
const KEEP_DAYS = 30;
const DATED_PATH = /^(\d{4}-\d{2}-\d{2})/;

const cutoff = new Date();
cutoff.setUTCDate(cutoff.getUTCDate() - (KEEP_DAYS - 1));
const cutoffDay = cutoff.toISOString().slice(0, 10);

const expired: string[] = [];
let cursor: string | undefined;

do {
  const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
  for (const blob of page.blobs) {
    const day = blob.pathname.slice(PREFIX.length).match(DATED_PATH)?.[1];
    if (day && day < cutoffDay) expired.push(blob.url);
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);

for (let i = 0; i < expired.length; i += 100) {
  await del(expired.slice(i, i + 100));
}

console.log(`Retention: deleted ${expired.length} blobs older than ${cutoffDay}`);
