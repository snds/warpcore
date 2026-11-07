import { z } from "zod";
import { createApi } from "./api.js";
import { environmentManager } from "./environment.js";

const token = z.string().min(16, "SANDBOX_TOKEN must be set, and long").parse(process.env.SANDBOX_TOKEN);
const manager = environmentManager();
await manager.sweep();
const server = createApi(manager, token).listen(Number(process.env.SANDBOX_PORT ?? 4200), "0.0.0.0");

const shutdown = () => {
  server.close();
  void manager.stopAll("the manager is stopping").finally(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
