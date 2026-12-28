import { randomUUID } from "node:crypto";
import { fastify } from "fastify";
export async function build(options = {}) {
  const server = fastify({
    genReqId: () => randomUUID(),
    requestIdHeader: "x-request-id",
    ...options,
    ajv: {
      ...options.ajv,
      customOptions: {
        ...options.ajv?.customOptions,
        coerceTypes: false,
      },
    },
  });

  server.post("/", function (request, reply) {
    console.log(request.body);
    reply.send("ok");
  });

  return server;
}
