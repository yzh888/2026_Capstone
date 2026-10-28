const {
  PROMPT_VERSION,
  generateDescription,
  getDescriptionGeneratorConfig,
} = require('../src/services/description-generator.service');

describe('service description generator', () => {
  const input = {
    categoryName: 'Plumbing',
    title: 'Blocked drain repair',
    skills: ['drain repair', 'plumbing'],
    tone: 'professional',
    language: 'en',
  };

  test('returns an editable structured draft without storing it', async () => {
    const moderate = jest.fn(async () => ({ results: [{ flagged: false }] }));
    const create = jest.fn(async () => ({
      output_text: JSON.stringify({
        description: 'Professional blocked drain repair for customers who need practical plumbing support. The service covers drain inspection and repair using the listed plumbing skills, with the exact work confirmed before the job begins.',
      }),
    }));
    const result = await generateDescription(input, {
      config: { apiKey: 'test-key', model: 'test-model', moderationModel: 'test-moderation', timeoutMs: 1000 },
      client: { responses: { create }, moderations: { create: moderate } },
    });

    expect(result).toEqual(expect.objectContaining({
      language: 'en',
      modelVersion: 'test-model',
      promptVersion: PROMPT_VERSION,
    }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(moderate).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0]).toEqual(expect.objectContaining({ store: false }));
  });

  test('rejects malformed model output', async () => {
    await expect(generateDescription(input, {
      config: { apiKey: 'test-key', model: 'test-model', moderationModel: 'test-moderation', timeoutMs: 1000 },
      client: {
        responses: { create: async () => ({ output_text: '{"description":"short"}' }) },
        moderations: { create: async () => ({ results: [{ flagged: false }] }) },
      },
    })).rejects.toMatchObject({ statusCode: 502, code: 'AI_DESCRIPTION_INVALID_RESPONSE' });
  });

  test('rejects unsafe provider input before calling the generation model', async () => {
    const create = jest.fn();
    await expect(generateDescription(input, {
      config: { apiKey: 'test-key', model: 'test-model', moderationModel: 'test-moderation', timeoutMs: 1000 },
      client: {
        responses: { create },
        moderations: { create: async () => ({ results: [{ flagged: true }] }) },
      },
    })).rejects.toMatchObject({ statusCode: 422, code: 'AI_DESCRIPTION_UNSAFE_INPUT' });
    expect(create).not.toHaveBeenCalled();
  });

  test('rejects generated text that fails the output safety check', async () => {
    const moderate = jest
      .fn()
      .mockResolvedValueOnce({ results: [{ flagged: false }] })
      .mockResolvedValueOnce({ results: [{ flagged: true }] });
    await expect(generateDescription(input, {
      config: { apiKey: 'test-key', model: 'test-model', moderationModel: 'test-moderation', timeoutMs: 1000 },
      client: {
        responses: { create: async () => ({
          output_text: JSON.stringify({
            description: 'Professional blocked drain repair based only on the supplied service details and listed plumbing skills for local customers.',
          }),
        }) },
        moderations: { create: moderate },
      },
    })).rejects.toMatchObject({ statusCode: 502, code: 'AI_DESCRIPTION_UNSAFE_OUTPUT' });
  });

  test('is disabled unless explicitly enabled', () => {
    expect(() => getDescriptionGeneratorConfig({ AI_DESCRIPTION_ENABLED: 'false' }))
      .toThrow(expect.objectContaining({ code: 'AI_DESCRIPTION_DISABLED' }));
  });

  test('can reuse the shared V3 API key', () => {
    expect(getDescriptionGeneratorConfig({
      AI_DESCRIPTION_ENABLED: 'true',
      AI_V3_API_KEY: 'shared-test-key',
      AI_DESCRIPTION_MODEL: 'test-model',
      AI_DESCRIPTION_TIMEOUT_MS: '5000',
    })).toEqual(expect.objectContaining({
      apiKey: 'shared-test-key', model: 'test-model', moderationModel: 'omni-moderation-latest',
    }));
  });
});
