import Fastify, { type FastifyInstance } from 'fastify';
import type { PipelineParams, PipelineResult } from '../pipeline/backtest.ts';

export interface ServerDeps {
  /** Injected so the HTTP layer stays free of chain/walrus wiring (testable). */
  runPipeline: (p: PipelineParams) => Promise<PipelineResult>;
  /** Bound config for the fields the caller doesn't send. */
  packageId?: string;
  memberCapId?: string;
}

interface RunBody {
  datasetId?: string;
  strategyId?: string;
  params?: Record<string, unknown>;
  seed?: number;
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false });

  app.post('/backtest/run', async (req, reply) => {
    const body = (req.body ?? {}) as RunBody;
    if (!body.datasetId || !body.strategyId) {
      return reply.code(400).send({ error: 'datasetId and strategyId are required' });
    }
    try {
      const result = await deps.runPipeline({
        packageId: deps.packageId ?? process.env.PACKAGE_ID ?? '',
        memberCapId: deps.memberCapId ?? process.env.MEMBER_CAP ?? '',
        datasetId: body.datasetId,
        strategyId: body.strategyId,
        params: body.params ?? {},
        seed: body.seed ?? 0,
      });
      const pkg = deps.packageId ?? process.env.PACKAGE_ID ?? '';
      return reply.code(200).send({
        ...result,
        network: 'testnet' as const,
        expectedTargets: [
          `${pkg}::artifact::mint`,
          `${pkg}::lineage::add_edge`,
          '0x2::transfer::public_freeze_object',
        ],
        summary: `Commit backtest result (sharpe ${result.stats.sharpe}) — mints 1 result artifact + 2 lineage edges, all frozen.`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Map the tamper gate and upstream failures to loud HTTP codes.
      if (/\b422\b|hash mismatch/i.test(msg)) return reply.code(422).send({ error: msg });
      if (/\b(503|ECONNREFUSED|fetch failed)\b/i.test(msg)) return reply.code(503).send({ error: msg });
      if (/\b400\b|bad strategy|distinct/i.test(msg)) return reply.code(400).send({ error: msg });
      req.log.error(msg);
      return reply.code(500).send({ error: msg });
    }
  });

  // async job status — reserved (design D4); not implemented in MVP
  app.get('/backtest/:id', async (_req, reply) => reply.code(501).send({ error: 'not implemented' }));

  return app;
}
