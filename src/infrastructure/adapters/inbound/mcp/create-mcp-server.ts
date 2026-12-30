import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { SUPPORTED_UPLOAD_CONTENT_TYPES } from '../../../../domain/entities/generation.js';
import {
  DomainError,
  HiggsfieldApiError,
} from '../../../../domain/errors/domain-errors.js';
import type { CancelGenerationUseCase } from '../../../../application/use-cases/cancel-generation.use-case.js';
import type { CreateUploadUrlUseCase } from '../../../../application/use-cases/create-upload-url.use-case.js';
import type { DeleteGenerationUseCase } from '../../../../application/use-cases/delete-generation.use-case.js';
import type { FetchModelDocsUseCase } from '../../../../application/use-cases/fetch-model-docs.use-case.js';
import type { GetGenerationStatusUseCase } from '../../../../application/use-cases/get-generation-status.use-case.js';
import type { SubmitGenerationUseCase } from '../../../../application/use-cases/submit-generation.use-case.js';
import type { WaitGenerationUseCase } from '../../../../application/use-cases/wait-generation.use-case.js';

export interface McpUseCases {
  submitGeneration: SubmitGenerationUseCase;
  getGenerationStatus: GetGenerationStatusUseCase;
  waitGeneration: WaitGenerationUseCase;
  cancelGeneration: CancelGenerationUseCase;
  deleteGeneration: DeleteGenerationUseCase;
  createUploadUrl: CreateUploadUrlUseCase;
  fetchModelDocs: FetchModelDocsUseCase;
}

function toJsonToolResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toErrorToolResult(err: unknown) {
  if (err instanceof HiggsfieldApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: err.message,
              code: err.code,
              statusCode: err.statusCode,
              correlationId: err.correlationId,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (err instanceof DomainError) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: `[${err.code}] ${err.message}` }],
    };
  }

  const message = err instanceof Error ? err.message : 'Error interno inesperado';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}

export function createHiggsfieldMcpServer(useCases: McpUseCases): McpServer {
  const server = new McpServer({
    name: 'open-higgsfield-mcp',
    version: '1.0.0',
  });

  server.registerResource(
    'higgsfield-docs-index',
    'higgsfield://docs/llms-index',
    {
      title: 'Higgsfield API Documentation Index',
      description: 'Índice oficial /docs/llms.txt con modelos y rutas de documentación.',
      mimeType: 'text/plain',
    },
    async (uri) => {
      const doc = await useCases.fetchModelDocs.execute('/docs/llms.txt');
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/plain',
            text: doc.content,
          },
        ],
      };
    },
  );

  server.registerTool(
    'higgsfield_get_docs',
    {
      title: 'Consultar documentación de modelos Higgsfield',
      description:
        'Obtiene /docs/llms.txt (por defecto) o una página específica de docs.higgsfield.ai para verificar el model_id y el esquema JSON exacto antes de lanzar una generación.',
      inputSchema: z.object({
        path: z
          .string()
          .optional()
          .describe('Ruta relativa en docs.higgsfield.ai. Por defecto: "/docs/llms.txt".'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ path }) => {
      try {
        const doc = await useCases.fetchModelDocs.execute(path);
        return toJsonToolResult(doc);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_submit_generation',
    {
      title: 'Enviar solicitud de generación a Higgsfield',
      description:
        'Envía un job asíncrono de imagen o vídeo a POST /{model_id}. Devuelve request_id y status_url. Nota: consume saldo de la cuenta.',
      inputSchema: z.object({
        model_id: z
          .string()
          .min(2)
          .describe(
            'Identificador de endpoint del modelo (ej. "higgsfield-ai/soul/v2/standard" o "lightricks/ltx-2.5/text-to-video/pro").',
          ),
        input: z
          .record(z.string(), z.unknown())
          .describe('Payload JSON específico del modelo (prompt, image_url, duration, etc.).'),
        idempotency_key: z
          .string()
          .max(255)
          .optional()
          .describe('Clave opcional Idempotency-Key para reintentos seguros.'),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ model_id, input, idempotency_key }) => {
      try {
        const receipt = await useCases.submitGeneration.execute({
          modelId: model_id,
          input,
          idempotencyKey: idempotency_key,
        });
        return toJsonToolResult(receipt);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_get_status',
    {
      title: 'Consultar estado y resultado de una generación',
      description:
        'Consulta GET /requests/{request_id}/status. Devuelve estado (queued, in_progress, completed, failed, nsfw, canceled) y URLs de salida cuando finaliza.',
      inputSchema: z.object({
        request_id: z.string().min(8).describe('UUID/ID devuelto por higgsfield_submit_generation.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        const result = await useCases.getGenerationStatus.execute(request_id);
        return toJsonToolResult(result);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_wait_for_result',
    {
      title: 'Esperar resultado de una generación (polling acotado)',
      description:
        'Hace polling hasta alcanzar un estado terminal o agotar timeout_ms. Si caduca el timeout, devuelve error con el request_id para seguir consultando.',
      inputSchema: z.object({
        request_id: z.string().min(8),
        poll_interval_ms: z.number().int().min(1500).max(15000).optional(),
        timeout_ms: z.number().int().min(5000).max(300000).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id, poll_interval_ms, timeout_ms }) => {
      try {
        const result = await useCases.waitGeneration.execute({
          requestId: request_id,
          pollIntervalMs: poll_interval_ms,
          timeoutMs: timeout_ms,
        });
        return toJsonToolResult(result);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_cancel_request',
    {
      title: 'Cancelar solicitud en cola',
      description:
        'Cancela una solicitud que aún esté en estado queued (POST /requests/{request_id}/cancel).',
      inputSchema: z.object({
        request_id: z.string().min(8),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        const res = await useCases.cancelGeneration.execute(request_id);
        return toJsonToolResult(res ?? { canceled: true, request_id });
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_delete_request_data',
    {
      title: 'Eliminar datos de una solicitud finalizada',
      description:
        'Borra inmediatamente archivos, prompt y parámetros de una solicitud terminada (DELETE /requests/{request_id}). Devuelve 409 si sigue activa.',
      inputSchema: z.object({
        request_id: z.string().min(8),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ request_id }) => {
      try {
        await useCases.deleteGeneration.execute(request_id);
        return toJsonToolResult({ deleted: true, request_id });
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  server.registerTool(
    'higgsfield_create_upload_url',
    {
      title: 'Generar URL prefirmada para subir media',
      description:
        'Solicita a POST /files/generate-upload-url una URL prefirmada (caduca en 1h). Sube el archivo con HTTP PUT usando upload_headers (sin credenciales de Higgsfield) y usa public_url en la generación.',
      inputSchema: z.object({
        content_type: z.enum(SUPPORTED_UPLOAD_CONTENT_TYPES),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ content_type }) => {
      try {
        const ticket = await useCases.createUploadUrl.execute(content_type);
        return toJsonToolResult(ticket);
      } catch (err) {
        return toErrorToolResult(err);
      }
    },
  );

  return server;
}
