# Open Higgsfield MCP Wrapper (`v1.2.0`)

## Qué es

Un servidor **Model Context Protocol (MCP)** en **TypeScript**, con **arquitectura hexagonal** y empaquetado en **Docker**, preparado para desplegar detrás de un proxy HTTPS (como Caddy en Arcane) y conectar agentes de IA —incluyendo **ChatGPT web (OAuth 2.1)**, Claude Code, Codex o Cursor— directamente a la API REST de **Open Higgsfield** (`https://api.higgsfield.ai`).

## Por qué se ha construido

El servidor MCP oficial de Higgsfield solo permite usar el plan de suscripción tradicional. En flujos de trabajo con agentes, **pagar por uso mediante la API de Open Higgsfield resulta más económico y predecible**.

Este wrapper permite que tus agentes descubran modelos actualizados, lean sus esquemas reales y lancen generaciones de imagen y vídeo contra tu API key de pago por uso (`KEY_ID:KEY_SECRET`).

## Autenticación dual (OAuth 2.1 + Bearer estático)

* **ChatGPT web / clientes OAuth MCP:** implementa descubrimiento **RFC 9728** (`/.well-known/oauth-protected-resource`), **RFC 8414** (`/.well-known/oauth-authorization-server`), **Dynamic Client Registration (RFC 7591)** (`/oauth/register`), flujo **Authorization Code + PKCE S256** con parámetro `iss` (RFC 9207) y `resource` (RFC 8707), y **Refresh Tokens** stateless firmados con HMAC-SHA256 (sobreviven a reinicios del contenedor sin base de datos).
* **Agentes con token estático (Codex, Claude Code, Cursor, scripts):** siguen funcionando contra `/mcp` enviando `Authorization: Bearer <MCP_AUTH_TOKEN>`.
* **Contraseña del consentimiento OAuth:** al conectar ChatGPT se abrirá la pantalla `/oauth/authorize` pidiendo `OAUTH_LOGIN_PASSWORD` (o directamente tu `MCP_AUTH_TOKEN` si no defines una contraseña aparte).
* **Revocación:** rotar `MCP_AUTH_TOKEN` invalida de inmediato todos los tokens OAuth emitidos anteriormente.

## Descubrimiento dinámico de modelos

1. `higgsfield_list_models`: parsea `/docs/llms.txt` con caché TTL (`DOCS_CACHE_TTL_MS`).
2. `higgsfield_search_docs`: consulta la API oficial de búsqueda `GET /docs/.well-known/search?q=...`.
3. `higgsfield_get_docs`: lee los `.md` de cada familia y workflow (acepta URLs absolutas de `docs.higgsfield.ai` o rutas relativas).
4. `higgsfield_submit_generation` + `higgsfield_wait_for_result` / `higgsfield_get_status` / `higgsfield_cancel_request` / `higgsfield_delete_request_data` / `higgsfield_create_upload_url`.

## Conexión en ChatGPT web (OAuth)

1. Abre **Plugins** → **`+`** → **Add custom MCP server**.
2. **Server URL:** `https://higgsfield-mcp.victorcastro.es/mcp`
3. **Authentication:** selecciona **OAuth** (deja Client ID y Client Secret vacíos para usar Dynamic Client Registration automáticamente).
4. Al abrirse tu pantalla de autorización en `https://higgsfield-mcp.victorcastro.es/oauth/authorize`, introduce tu `OAUTH_LOGIN_PASSWORD` (o tu `MCP_AUTH_TOKEN`) y pulsa **Autorizar**.
