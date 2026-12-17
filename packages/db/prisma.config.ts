import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// The Prisma CLI runs on Node, so it does not get Bun's automatic .env loading.
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
