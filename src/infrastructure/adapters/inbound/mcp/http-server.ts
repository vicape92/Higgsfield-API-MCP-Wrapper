import type { Server } from 'node:http';
import { createMcpExpressApp } from '@modelcontextprotocol/express';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import type { Request, Response } from 'express';
import type { AppConfig } from '../../../config/env.js';
import { createBearerAuthMiddleware } from './bearer-auth.middleware.js';
import { createHiggsfieldMcpServer, type McpUseCases } from './create-mcp-server.js';

export function startMcpHttpServer(
  config: AppConfig,
  useCases: McpUseCases,
): Server {
  const app = createMcpExpressApp({
    host: config.host,
    ...(config.allowedHosts ? { allowedHosts: config.allowedHosts } : {}),
  });

  app.disable('x-powered-by');

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', service: 'open-higgsfield-mcp' });
  });

  const authMiddleware = createBearerAuthMiddleware(config.mcpAuthToken);

  app.post('/mcp', authMiddleware, async (req: Request, res: Response) => {
    const server = createHiggsfieldMcpServer(useCases);
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Modo stateless: seguro para Docker y escalado horizontal
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('Error procesando petición MCP:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Usa POST /mcp (Streamable HTTP stateless).',
      },
      id: null,
    });
  };

  app.get('/mcp', authMiddleware, methodNotAllowed);
  app.delete('/mcp', authMiddleware, methodNotAllowed);

  return app.listen(config.port, config.host, () => {
    console.log(
      `[higgsfield-mcp] Escuchando en http://${config.host}:${config.port}/mcp`,
    );
  });
}
