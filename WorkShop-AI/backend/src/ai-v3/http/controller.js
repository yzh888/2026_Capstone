function createController(service) {
  return {
    async create(request, response) {
      response.status(201).json({ data: await service.create(request.auth.userId, request.body) });
    },
    async get(request, response) {
      response.json({ data: await service.get(request.auth.userId, request.params.id, request.query) });
    },
    async remove(request, response) {
      await service.remove(request.auth.userId, request.params.id);
      response.status(204).end();
    },
    async submit(request, response) {
      const result = await service.submit(request.auth.userId, request.params.id, request.body);
      response.status(result.status === 'processing' ? 202 : 200).json({ data: result });
    },
  };
}

module.exports = { createController };
