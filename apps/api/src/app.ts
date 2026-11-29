import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { openLibrary, type Library } from '@where/library';
import type { ApiConfig } from './config';
import { libraryRoutes } from './routes/library';

export const API_VERSION = '0.1.0';

export interface AppDeps {
  library?: Library;
}

export async function buildApp(config: ApiConfig, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });
  const library = deps.library ?? openLibrary(config.libraryDir);
  if (!deps.library) app.addHook('onClose', async () => library.close());

  await app.register(cors, { origin: [config.webOrigin], methods: ['GET', 'HEAD'] });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err.validation) {
      return reply
        .status(400)
        .send({ error: 'Bad Request', message: err.message, statusCode: 400 });
    }
    const status =
      err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) req.log.error(err);
    return reply.status(status).send({
      error: status === 500 ? 'Internal Server Error' : (err.name ?? 'Error'),
      message: status === 500 ? 'Unexpected server error' : err.message,
      statusCode: status,
    });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: 'Not Found', message: 'Route not found', statusCode: 404 }),
  );

  app.get('/api/health', async () => ({ status: 'ok' as const, version: API_VERSION }));
  await app.register(libraryRoutes, { prefix: '/api', library });

  return app;
}
