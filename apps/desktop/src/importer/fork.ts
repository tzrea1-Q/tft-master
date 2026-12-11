// The import process without Electron (serve.ts): a child process of Node's.

import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { FromImporter, ImportProcess } from "./messages.ts";

export function forkImporter(): ImportProcess {
  // "advanced" carries byte arrays as they are.
  const child = fork(fileURLToPath(new URL("./process.ts", import.meta.url)), [], { serialization: "advanced" });
  return {
    send: (message) => void child.send(message),
    onMessage: (listener) => void child.on("message", (m) => listener(m as FromImporter)),
    onExit: (listener) => void child.on("exit", () => listener()),
    kill: () => void child.kill(),
  };
}
