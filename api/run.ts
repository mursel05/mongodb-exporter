import { handleSchedule } from "@vercel/schedules";
import { runExportDb } from "../lib/exportDb.js";

export const POST = handleSchedule(async (metadata) => {
  if (process.env.VERCEL_ENV !== "production") {
    console.log(
      `Skipping "${metadata.name}": VERCEL_ENV=${process.env.VERCEL_ENV}`,
    );
    return;
  }

  console.log(`Schedule "${metadata.name}" run ${metadata.executionId}`);
  await runExportDb();
});
