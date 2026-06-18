import Fastify from 'fastify';
import { PgStore } from '../store/pg.ts';
import { registerIndexerRoutes } from './routes.ts';

function reqEnv(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
}

async function main(): Promise<void> {
  const store = new PgStore(reqEnv('DATABASE_URL'));
  await store.init();
  const app = Fastify({ logger: true });
  registerIndexerRoutes(app, store);
  const port = Number(process.env.INDEXER_READER_PORT ?? '8742');
  await app.listen({ port, host: '127.0.0.1' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
