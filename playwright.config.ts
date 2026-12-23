import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { hash, openDB } from "./server/database.ts";

if (!process.env.TEST_WORKER_INDEX) {
  const dir = mkdtempSync(join(tmpdir(), "central-test-"));
  process.env.CENTRAL_TEST_DIR = dir;
  process.env.CENTRAL_TEST_KEY = randomBytes(32).toString("hex");
  const db = openDB(dir, true);
  db.prepare("INSERT INTO settings VALUES('admin',?)").run(hash(process.env.CENTRAL_TEST_KEY));
  db.close();
}
const baseURL = "http://127.0.0.1:4217";
export default defineConfig({
  testMatch: "tests/*.spec.ts",
  workers: 1,
  use: {
    baseURL,
    launchOptions: {
      executablePath: existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined,
    },
  },
  webServer: {
    command: "node server/index.ts --production",
    url: `${baseURL}/api/health`,
    env: {
      PORT: "4217",
      HOST: "127.0.0.1",
      CENTRAL_DATA_DIR: process.env.CENTRAL_TEST_DIR ?? "",
      CENTRAL_FIREBASE_FILE: "",
    },
  },
});
