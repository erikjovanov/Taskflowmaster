import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@shared/schema";

// Initialize postgres connection
const connectionString = process.env.DATABASE_URL || "";
const client = postgres(connectionString, { max: 1 });

// Initialize drizzle with postgres client and schema
export const db = drizzle(client, { schema });