import { resolveLibraryDir } from '@where/library';

export interface ApiConfig {
  host: string;
  port: number;
  webOrigin: string;
  libraryDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const port = Number(env.API_PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid API_PORT: ${env.API_PORT}`);
  }
  return {
    host: env.API_HOST ?? '127.0.0.1',
    port,
    webOrigin: env.WEB_ORIGIN ?? 'http://localhost:5173',
    libraryDir: resolveLibraryDir(env),
  };
}
