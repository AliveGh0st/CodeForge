import type { Config } from "drizzle-kit";
import path from "node:path";

const dataDir = process.env.CODEFORGE_DATA_DIR ?? ".codeforge";

export default {
  schema: "./lib/db/schema.ts",
  out: "./lib/db/migrations",
  dialect: "sqlite",
  dbCredentials: {
    url: path.join(dataDir, "codeforge.db"),
  },
  verbose: true,
  strict: true,
} satisfies Config;
