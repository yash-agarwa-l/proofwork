import { existsSync } from "node:fs";

/** Scripts run outside Next, so they load .env.local themselves. */
export function loadEnv() {
  for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);
}
