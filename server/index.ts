import express from "express";
import { api } from "./api.ts";
import { openDB } from "./database.ts";
import { flush } from "./push.ts";

const db = openDB();
const app = express();
app.disable("x-powered-by");
app.use("/api", api(db));
const port = Number(process.env.PORT || 3000);
if (process.argv.includes("--production")) app.use(express.static("dist"));
else {
  const vite = await import("vite");
  const server = await vite.createServer({
    server: { middlewareMode: true, hmr: { port: port + 101 } },
  });
  app.use(server.middlewares);
}
app.listen(port, process.env.HOST || "127.0.0.1", () => console.log("Central aktif di port", port));
async function dispatch() {
  try {
    await flush(db);
  } finally {
    setTimeout(dispatch, 3000);
  }
}
void dispatch();
