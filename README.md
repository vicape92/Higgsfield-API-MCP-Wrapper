# Open Higgsfield MCP Wrapper

Un servidor **Model Context Protocol (MCP)** en TypeScript con arquitectura hexagonal, empaquetado en Docker y preparado para desplegarse detrás de Caddy (por ejemplo, gestionado con **Arcane**), que conecta cualquier agente de IA con la API de pago por uso de **Open Higgsfield** (`https://api.higgsfield.ai`).

---

## ¿Qué es este proyecto?

Es un *wrapper* ligero y desacoplado que expone las capacidades de generación de imágenes y vídeo de **Open Higgsfield** como herramientas MCP sobre **Streamable HTTP (HTTPS)**.

En lugar de acoplar el servidor a una lista fija de modelos, el wrapper:
- Permite invocar cualquier modelo disponible en `api.higgsfield.ai` mediante su `model_id` y payload JSON.
- Incluye acceso integrado a la documentación oficial (`docs.higgsfield.ai/docs/llms.txt`) para que el propio agente descubra los modelos y esquemas actualizados antes de generar.
- Gestiona el ciclo asíncrono completo de las generaciones: envío (`submit`), consulta de estado (`get_status`), espera acotada (`wait_for_result`), cancelación (`cancel`), borrado de datos (`delete`) y generación de URLs prefirmadas para subir archivos (`create_upload_url`).

---

## ¿Por qué se ha construido?

El **MCP oficial de Higgsfield** está ligado a su plan de **suscripción mensual**. Para muchos flujos de trabajo con agentes de IA —especialmente usos intermitentes, automatizaciones o pruebas puntuales— pagar una cuota fija resulta menos rentable que el modelo de **pago por uso (por token/generación)** que ofrece la API de **Open Higgsfield** (`open.higgsfield.ai`).

Este proyecto nace para cubrir ese hueco:
- **Pago por uso real:** permite que tu agente utilice la API de Open Higgsfield con tu `HIGGSFIELD_API_KEY` en lugar de depender de una suscripción tradicional.
- **Control y seguridad:** se despliega en tu propia infraestructura con autenticación Bearer (`MCP_AUTH_TOKEN`), validación de cabeceras `Host` y ejecución en contenedor *read-only* sin privilegios.
- **Mantenibilidad:** construido en TypeScript con **arquitectura hexagonal** (Dominio, Aplicación e Infraestructura) para facilitar pruebas unitarias y cambios de transporte o adaptadores sin tocar la lógica de negocio.

---

## Arquitectura

```text
src/
├── domain/          # Entidades, errores de dominio y puertos (sin dependencias externas)
├── application/     # Casos de uso (submit, status, wait, cancel, delete, upload, docs)
├── infrastructure/  # Adaptadores HTTP a Higgsfield, servidor MCP Express y configuración
└── main.ts          # Composition root
```

---

## Herramientas MCP expuestas

| Herramienta | Propósito |
| :--- | :--- |
| `higgsfield_get_docs` | Consulta `/docs/llms.txt` o una ruta de `docs.higgsfield.ai` para obtener el `model_id` y el esquema exacto. |
| `higgsfield_create_upload_url` | Genera una URL prefirmada para subir imágenes, audio o vídeo antes de usarlos en una generación. |
| `higgsfield_submit_generation` | Envía una generación asíncrona a `POST /{model_id}` y devuelve `request_id` y `status_url`. |
| `higgsfield_get_status` | Consulta el estado actual (`queued`, `in_progress`, `completed`, `failed`, `nsfw`, `canceled`) y las URLs resultantes. |
| `higgsfield_wait_for_result` | Realiza *polling* con timeout acotado hasta alcanzar un estado terminal. |
| `higgsfield_cancel_request` | Cancela una solicitud que todavía esté en cola (`queued`). |
| `higgsfield_delete_request_data` | Elimina los archivos y parámetros de una solicitud ya finalizada. |

---

## Variables de entorno

Copia `.env.example` o configúralas directamente en **Arcane**:

```env
# Credencial de Open Higgsfield (formato obligatorio: KEY_ID:KEY_SECRET)
HIGGSFIELD_API_KEY=tu_key_id:tu_key_secret

# Token Bearer para proteger el endpoint /mcp (ej: openssl rand -hex 32)
MCP_AUTH_TOKEN=tu_token_secreto_largo

# Dominio público permitido (evita errores 403 por protección DNS rebinding)
MCP_ALLOWED_HOSTS=mcp-higgsfield.tudominio.com,localhost,127.0.0.1

# Opcionales
HIGGSFIELD_API_BASE_URL=https://api.higgsfield.ai
HTTP_TIMEOUT_MS=30000
MAX_POLL_TIMEOUT_MS=120000
```

---

## Despliegue en Docker (Arcane + Caddy existente)

1. Ajusta el nombre de la red externa de Caddy en `compose.yaml` (por defecto `caddy_net`) o expón `127.0.0.1:3000:3000` si tu Caddy corre nativo en el host.
2. Configura las variables de entorno anteriores en el proyecto dentro de Arcane.
3. Añade el bloque `reverse_proxy` a tu Caddy existente (con `flush_interval -1` para no romper el streaming MCP) y recarga Caddy:
   ```caddyfile
   mcp-higgsfield.tudominio.com {
       encode zstd gzip

       reverse_proxy higgsfield-mcp:3000 {
           flush_interval -1
       }
   }
   ```
4. Levanta el stack desde Arcane y verifica el estado en `https://mcp-higgsfield.tudominio.com/health`.

---

## Conexión desde un agente de IA

Configura tu cliente MCP (Streamable HTTP sobre HTTPS) apuntando al endpoint `/mcp` con el token Bearer definido:

```json
{
  "mcpServers": {
    "open-higgsfield": {
      "type": "http",
      "url": "https://mcp-higgsfield.tudominio.com/mcp",
      "headers": {
        "Authorization": "Bearer TU_MCP_AUTH_TOKEN"
      }
    }
  }
}
```