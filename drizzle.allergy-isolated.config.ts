import { defineConfig } from "drizzle-kit";
import "./server/tests/allergyIsolation.setup";

export default defineConfig({
  schema: "./server/tests/allergyAudit.schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
