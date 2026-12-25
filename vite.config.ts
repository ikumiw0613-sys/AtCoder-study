import { defineConfig } from 'vitest/config';
import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { GET as handleRatingGet } from './api/rating';
import { GET as handleContestsGet } from './api/contests';

interface NodeLikeRequest {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface NodeLikeResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function attachApiRoutes(middlewares: ViteDevServer['middlewares'] | PreviewServer['middlewares']) {
  middlewares.use(async (rawReq, rawRes, next) => {
    const req = rawReq as unknown as NodeLikeRequest;
    const res = rawRes as unknown as NodeLikeResponse;
    const reqUrl = req.url ?? '';
    if (!reqUrl.startsWith('/api/rating') && !reqUrl.startsWith('/api/contests')) {
      next();
      return;
    }

    try {
      const hostHeader = req.headers.host;
      const host = Array.isArray(hostHeader) ? hostHeader[0] : (hostHeader ?? 'localhost');
      const fullUrl = new URL(reqUrl, `http://${host}`);
      const webReq = new Request(fullUrl.toString(), { method: req.method ?? 'GET' });
      const webRes =
        fullUrl.pathname === '/api/rating'
          ? await handleRatingGet(webReq)
          : await handleContestsGet();

      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const body = await webRes.text();
      res.end(body);
    } catch (err) {
      next(err);
    }
  });
}

function algonoteApiPlugin(): Plugin {
  return {
    name: 'algonote-api-middleware',
    configureServer(server) {
      attachApiRoutes(server.middlewares);
    },
    configurePreviewServer(server) {
      attachApiRoutes(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), algonoteApiPlugin()],
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // TypeScript のソースで配布されるため、Node に直接読ませず Vite で変換する
    server: { deps: { inline: ['algorithm-detector'] } },
  },
});
