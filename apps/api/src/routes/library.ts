import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  repository,
  resolveInside,
  type Character,
  type Library,
  type Scene,
} from '@where/library';

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
} as const;

const pageQuery = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
    offset: { type: 'integer', minimum: 0, maximum: 1000000, default: 0 },
  },
} as const;

type IdRequest = FastifyRequest<{ Params: { id: number } }>;
type PageRequest = FastifyRequest<{ Querystring: { limit: number; offset: number } }>;

function notFound(what: string): Error {
  return Object.assign(new Error(`${what} not found`), { statusCode: 404, name: 'Not Found' });
}

function sceneDto(s: Scene) {
  return {
    id: s.id,
    name: s.name,
    mime: s.mime,
    width: s.width,
    height: s.height,
    bytes: s.bytes,
    source: s.source,
    createdAt: s.createdAt,
    imageUrl: `/api/scenes/${s.id}/image`,
  };
}

function characterDto(c: Character) {
  return { ...sceneDto(c), hasAlpha: c.hasAlpha, imageUrl: `/api/characters/${c.id}/image` };
}

async function sendImage(
  library: Library,
  record: Scene,
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const etag = `"${record.sha256}"`;
  reply.header('ETag', etag).header('Cache-Control', 'no-cache');
  if (req.headers['if-none-match'] === etag) return reply.status(304).send();

  const path = resolveInside(library.dir, record.file);
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) throw notFound('Image file');
  return reply.type(record.mime).header('Content-Length', info.size).send(createReadStream(path));
}

export const libraryRoutes: FastifyPluginAsync<{ library: Library }> = async (app, { library }) => {
  const repo = repository(library.db);

  app.get('/scenes', { schema: { querystring: pageQuery } }, async (req: PageRequest) => ({
    items: repo.listScenes(req.query).map(sceneDto),
    total: repo.countScenes(),
    limit: req.query.limit,
    offset: req.query.offset,
  }));

  app.get('/scenes/:id', { schema: { params: idParams } }, async (req: IdRequest) => {
    const scene = repo.getScene(req.params.id);
    if (!scene) throw notFound('Scene');
    const appearances = repo
      .appearancesInScene(scene.id)
      .map(({ characterId, bbox }) => ({ characterId, bbox }));
    return { ...sceneDto(scene), appearances };
  });

  app.get('/scenes/:id/image', { schema: { params: idParams } }, async (req: IdRequest, reply) => {
    const scene = repo.getScene(req.params.id);
    if (!scene) throw notFound('Scene');
    return sendImage(library, scene, req, reply);
  });

  app.get('/characters', { schema: { querystring: pageQuery } }, async (req: PageRequest) => ({
    items: repo.listCharacters(req.query).map(characterDto),
    total: repo.countCharacters(),
    limit: req.query.limit,
    offset: req.query.offset,
  }));

  app.get('/characters/:id', { schema: { params: idParams } }, async (req: IdRequest) => {
    const character = repo.getCharacter(req.params.id);
    if (!character) throw notFound('Character');
    const appearances = repo
      .appearancesOfCharacter(character.id)
      .map(({ sceneId, bbox }) => ({ sceneId, bbox }));
    return { ...characterDto(character), appearances };
  });

  app.get(
    '/characters/:id/image',
    { schema: { params: idParams } },
    async (req: IdRequest, reply) => {
      const character = repo.getCharacter(req.params.id);
      if (!character) throw notFound('Character');
      return sendImage(library, character, req, reply);
    },
  );
};
