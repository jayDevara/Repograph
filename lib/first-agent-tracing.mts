import { setTimeout } from "node:timers/promises";
import { NotFoundError } from "langsmith";

export async function confirmSubmittedTrace(readRun: () => Promise<unknown>): Promise<void> {
  // Ingestion can finish before a new trace becomes readable. Retry only that 404.
  const delays = [250, 500, 1000, 2000, 4000];
  for (let attempt = 0; ; attempt++) {
    try {
      await readRun();
      return;
    } catch (error: unknown) {
      if (!(error instanceof NotFoundError) || attempt === delays.length) throw error;
      await setTimeout(delays[attempt]);
    }
  }
}
