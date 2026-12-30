import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ValidationError } from '../src/domain/errors/domain-errors.js';
import {
  HiggsfieldDocsAdapter,
  parseModelsFromLlmsTxt,
} from '../src/infrastructure/adapters/outbound/higgsfield-docs.adapter.js';

const SAMPLE_LLMS_TXT = `# Higgsfield API Docs

## Image models

- [Muse Image 2.0](https://docs.higgsfield.ai/docs/models/muse-image-2-0.md) covers text-to-image and editing at 1K or 2K.

## Video models

- [Muse Video 2.0](https://docs.higgsfield.ai/docs/models/muse-video-2-0.md) covers 720p generation.
- [Kling 4.5 Preview](https://docs.higgsfield.ai/docs/models/kling-4-5-preview.md) covers text and image inputs.

## Getting started

- [Quickstart](https://docs.higgsfield.ai/docs/quickstart.md): First generation walkthrough.
`;

describe('HiggsfieldDocsAdapter', () => {
  it('parsea modelos de imagen y vídeo de llms.txt y marca preview', () => {
    const models = parseModelsFromLlmsTxt(SAMPLE_LLMS_TXT);
    assert.equal(models.length, 3);
    assert.equal(models[0]?.modality, 'image');
    assert.equal(models[0]?.isPreview, false);
    assert.equal(models[2]?.name, 'Kling 4.5 Preview');
    assert.equal(models[2]?.modality, 'video');
    assert.equal(models[2]?.isPreview, true);
  });

  it('acepta tanto URL absoluta de docs.higgsfield.ai como ruta relativa y aplica caché TTL', async () => {
    let fetchCalls = 0;
    const fakeFetch: typeof fetch = async (input) => {
      fetchCalls += 1;
      return new Response(`doc for ${String(input)}`, { status: 200 });
    };

    const adapter = new HiggsfieldDocsAdapter(
      'https://docs.higgsfield.ai',
      5000,
      60_000,
      fakeFetch,
    );

    const first = await adapter.fetchDoc(
      'https://docs.higgsfield.ai/docs/models/muse-image-2-0/text-to-image.md',
    );
    const second = await adapter.fetchDoc(
      '/docs/models/muse-image-2-0/text-to-image.md',
    );

    assert.equal(fetchCalls, 1);
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(
      first.url,
      'https://docs.higgsfield.ai/docs/models/muse-image-2-0/text-to-image.md',
    );
  });

  it('bloquea orígenes externos y URLs protocol-relative (anti-SSRF)', async () => {
    const adapter = new HiggsfieldDocsAdapter(
      'https://docs.higgsfield.ai',
      5000,
      60_000,
      async () => new Response('never', { status: 200 }),
    );

    await assert.rejects(
      () => adapter.fetchDoc('https://evil.example.com/docs/llms.txt'),
      ValidationError,
    );
    await assert.rejects(
      () => adapter.fetchDoc('//evil.example.com/docs/llms.txt'),
      ValidationError,
    );
  });

  it('consulta /docs/.well-known/search con query codificada', async () => {
    let calledUrl = '';
    const adapter = new HiggsfieldDocsAdapter(
      'https://docs.higgsfield.ai',
      5000,
      60_000,
      async (input) => {
        calledUrl = String(input);
        return new Response('# Results', { status: 200 });
      },
    );

    const res = await adapter.searchDocs('muse image edit');
    assert.equal(
      calledUrl,
      'https://docs.higgsfield.ai/docs/.well-known/search?q=muse+image+edit',
    );
    assert.equal(res.content, '# Results');
  });
});
