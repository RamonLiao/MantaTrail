import { GraphqlEventSource } from './source/graphql.ts';
import { PgStore } from './store/pg.ts';
import { runWriter } from './writer.ts';

function reqEnv(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
}

async function main(): Promise<void> {
  const store = new PgStore(reqEnv('DATABASE_URL'));
  await store.init();
  const source = new GraphqlEventSource({
    endpoint: reqEnv('SUI_GRAPHQL_URL'),
    packageId: reqEnv('PACKAGE_ID'),
  });
  const pollMs = Number(process.env.INDEXER_POLL_MS ?? '2000');
  console.log(`[indexer] writer started, poll=${pollMs}ms, pkg=${process.env.PACKAGE_ID}`);
  await runWriter(source, store, { pollMs });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
