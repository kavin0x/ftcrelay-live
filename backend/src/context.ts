import type { Database } from "./db";
import type { User } from "./auth";

export type GraphQLContext = {
  db: Database;
  recordingsDir: string;
  user: User | null;
  request: Request;
};