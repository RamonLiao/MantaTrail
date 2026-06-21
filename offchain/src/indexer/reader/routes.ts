import type { FastifyInstance } from 'fastify';
import type { Store } from '../store/types.ts';

export function registerIndexerRoutes(app: FastifyInstance, store: Store): void {
  app.get('/health', async () => ({ cursor: await store.getCursor() }));

  app.get('/workspaces', async () => ({ workspaces: await store.listWorkspaces() }));

  app.get<{ Params: { id: string } }>('/workspaces/:id', async (req, reply) => {
    const ws = await store.getWorkspace(req.params.id);
    if (!ws) return reply.code(404).send({ error: 'workspace not found' });
    return ws;
  });

  app.get<{ Params: { id: string } }>('/workspaces/:id/graph', async (req) => {
    return store.getGraph(req.params.id); // {} for unknown id -> empty nodes/edges (valid, not an error)
  });

  app.get<{ Params: { id: string } }>('/artifacts/:id', async (req, reply) => {
    const a = await store.getArtifact(req.params.id);
    if (!a) return reply.code(404).send({ error: 'artifact not found' });
    return a;
  });

  app.get<{ Params: { digest: string } }>('/artifacts/by-digest/:digest', async (req, reply) => {
    const arts = await store.getArtifactsByDigest(req.params.digest);
    if (arts.length === 0) return reply.code(404).send({ error: 'not indexed' });
    return { artifacts: arts };
  });

  app.get('/listings', async () => ({ listings: await store.listListings() }));

  app.get<{ Params: { id: string } }>('/listings/:id/subscriptions', async (req) => {
    return { subscriptions: await store.getSubscriptions(req.params.id) };
  });
}
