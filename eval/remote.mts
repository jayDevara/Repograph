import { Client } from "langsmith";
import { z } from "zod";
import { fingerprint, exampleSchema, inputSchema } from "./data.mts";
import type { FrozenExample } from "./data.mts";

export function evaluationClient() {
  let failed = false;
  const client = new Client({ timeout_ms: 10000, callerOptions: { maxRetries: 0 }, fetchImplementation: async (input, init) => {
    try {
      const response = await fetch(input, init);
      if (!response.ok) {
        const url = new URL(input instanceof Request ? input.url : String(input));
        throw new Error(`HTTP ${response.status} at ${url.pathname}`);
      }
      return response;
    } catch (error) {
      failed = true;
      // The installed legacy SDK overrides callerOptions.maxRetries. Its documented
      // cancellation path avoids detached retries after any failed HTTP request.
      throw new Error(`AbortError: evaluation transport failed (${error instanceof Error ? error.message : "unknown"})`);
    }
  } });
  return { client, failed: () => failed };
}
const remoteDatasetSchema = z.object({ id: z.uuid(), name: z.string() });
const remoteExampleSchema = z.object({ id: z.uuid(), inputs: inputSchema,
  outputs: z.object({ role: z.string().optional() }).strict().nullable().optional(), metadata: z.object({ frozen: exampleSchema }) });
export function remoteExampleId(identity: string) {
  return `${identity.slice(0, 8)}-${identity.slice(8, 12)}-5${identity.slice(13, 16)}-a${identity.slice(17, 20)}-${identity.slice(20, 32)}`;
}
export async function publishDataset(client: Client, task: string, rows: FrozenExample[], progress?: (value: {
  task: string; datasetId: string; completed: string[]; missing: string[];
}) => Promise<void>) {
  const digest = fingerprint(rows), name = `repograph-${task}-${digest}`;
  let dataset;
  if (await client.hasDataset({ datasetName: name })) dataset = remoteDatasetSchema.parse(await client.readDataset({ datasetName: name }));
  else dataset = remoteDatasetSchema.parse(await client.createDataset(name, { dataType: "kv", metadata: { fingerprint: digest },
    description: "Frozen public parser contexts. References and coverage metadata are excluded from generator inputs." }));
  if (dataset.name !== name) throw new Error("Dataset identity mismatch.");
  const present = new Set<string>();
  const checkpoint = async () => progress?.({ task, datasetId: dataset.id,
    completed: rows.filter((row) => present.has(remoteExampleId(row.id))).map((row) => row.id),
    missing: rows.filter((row) => !present.has(remoteExampleId(row.id))).map((row) => row.id) });
  for await (const raw of client.listExamples({ datasetId: dataset.id, limit: rows.length + 1 })) {
    const example = remoteExampleSchema.parse(raw), expected = rows.find((row) => remoteExampleId(row.id) === example.id);
    if (!expected || JSON.stringify(example.inputs) !== JSON.stringify(expected.input) ||
      JSON.stringify(example.metadata.frozen) !== JSON.stringify(expected) || JSON.stringify(example.outputs) !== JSON.stringify(expected.reference)) {
      throw new Error("Published example differs from frozen manifest; nothing was deleted.");
    }
    present.add(example.id);
  }
  await checkpoint();
  for (const row of rows) {
    const id = remoteExampleId(row.id);
    if (present.has(id)) continue;
    const created = remoteExampleSchema.parse(await client.createExample({ id, dataset_id: dataset.id, inputs: row.input,
      reference_outputs: row.reference, metadata: { frozen: row } }));
    if (created.id !== id) throw new Error("Created example identity mismatch.");
    present.add(id);
    await checkpoint();
    console.log(JSON.stringify({ publication: task, completed: present.size, planned: rows.length }));
  }
  const version = z.object({ as_of: z.string().datetime({ offset: true }) }).parse(await client.readDatasetVersion({ datasetId: dataset.id, tag: "latest" }));
  return { ...dataset, version: version.as_of, fingerprint: digest };
}
export async function materialize(client: Client, task: string, planned: FrozenExample[]) {
  const digest = fingerprint(planned), name = `repograph-${task}-${digest}`;
  const dataset = remoteDatasetSchema.parse(await client.readDataset({ datasetName: name }));
  const version = z.object({ as_of: z.string().datetime({ offset: true }) }).parse(await client.readDatasetVersion({ datasetId: dataset.id, tag: "latest" }));
  const remote: FrozenExample[] = [];
  for await (const raw of client.listExamples({ datasetId: dataset.id, asOf: version.as_of, limit: planned.length + 1 })) {
    const example = remoteExampleSchema.parse(raw), row = example.metadata.frozen;
    if (example.id !== remoteExampleId(row.id) || JSON.stringify(example.inputs) !== JSON.stringify(row.input) ||
      JSON.stringify(example.outputs) !== JSON.stringify(row.reference)) throw new Error("Remote example integrity failure.");
    remote.push(row);
  }
  const ordered = planned.map((row) => {
    const found = remote.find((entry) => entry.id === row.id);
    if (!found || JSON.stringify(found) !== JSON.stringify(row)) throw new Error(`Missing/changed published identity: ${row.id}`);
    return found;
  });
  if (remote.length !== planned.length || fingerprint(ordered) !== digest) throw new Error("Remote dataset is partial or changed.");
  return { datasetId: dataset.id, version: version.as_of, fingerprint: digest, rows: ordered };
}
