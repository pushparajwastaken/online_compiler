import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export type { PrismaClient } from "./generated/prisma/client";

export function createPrisma(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing. Copy .env.example to .env and run `bun run dev`.");
  }
  // Fail quickly when Postgres is down instead of leaving requests hanging.
  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 3000 });
  return new PrismaClient({ adapter });
}
