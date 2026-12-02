/** Shared executor type so engine helpers can run inside or outside a transaction. */

import type { AppDatabase } from "../db/client";

export type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
export type Executor = AppDatabase | Transaction;
