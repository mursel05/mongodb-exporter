import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { put } from "@vercel/blob";

const PREFIX = "backups/mongo/";
const MULTIPART_THRESHOLD = 64 * 1024 * 1024;

const [file, day = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
if (!file) throw new Error("Usage: upload.ts <archive> [YYYY-MM-DD]");

const { size } = await stat(file);
const multipart = size > MULTIPART_THRESHOLD;

const blob = await put(
  `${PREFIX}${day}.archive.gz`,
  multipart ? createReadStream(file) : await readFile(file),
  {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    multipart,
    contentType: "application/gzip",
  },
);

console.log(`Uploaded ${blob.pathname} (${size} bytes, multipart: ${multipart})`);
