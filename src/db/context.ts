import { AsyncLocalStorage } from "node:async_hooks";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "./schema";

export type DatabaseExecutor = Omit<NodePgDatabase<typeof schema>, "$client">;

const databases = new AsyncLocalStorage<DatabaseExecutor>();
const mcpClients = new AsyncLocalStorage<string>();

export const currentDatabase = () => databases.getStore();
export const currentMcpClient = () => mcpClients.getStore();
export const withDatabase = <T>(db: DatabaseExecutor, fn: () => T): T => databases.run(db, fn);
export const withMcpClient = <T>(clientId: string, fn: () => T): T => mcpClients.run(clientId, fn);
