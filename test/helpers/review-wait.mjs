import { spawn } from "node:child_process";
import { constants } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export const SCRIPT = path.resolve("src/review-wait.mjs");

export function start(t, store, id) {
  const child = spawn(process.execPath, [SCRIPT, id, "--store", store], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill());
  let stdout = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  return { child, done: new Promise((resolve) => child.once("close", (code) => resolve({ code, stdout }))) };
}

// Holds the command's next read of `file`, a named pipe, until the returned
// handle is written and closed.
export async function heldRead(child, file) {
  // A non-blocking open for writing fails with ENXIO until a reader is there.
  for (const deadline = Date.now() + 30_000; child.exitCode == null && Date.now() < deadline;) {
    try {
      const probe = await fsp.open(file, constants.O_WRONLY | constants.O_NONBLOCK);
      const pipe = await fsp.open(file, "w");
      await probe.close();
      return pipe;
    } catch (error) {
      if (error.code !== "ENXIO") throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  throw new Error(`the command never read ${file}`);
}

export async function answer(pipe, text) {
  await pipe.writeFile(text);
  await pipe.close();
}
