import { randomUUID } from "node:crypto";
import { fastify } from "fastify";
import * as deleteTask from "./operations/deleteTask.mjs";
import * as getTask from "./operations/getTask.mjs";
import * as postTask from "./operations/postTask.mjs";
import * as putTask from "./operations/putTask.mjs";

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

  // In-memory task store: task data keyed by its uuid. It is registered on the
  // server and reachable from every route through `request.server.tasks`.
  server.decorate("tasks", new Map());

  server.route(postTask);
  server.route(getTask);
  server.route(putTask);
  server.route(deleteTask);

  server.post("/", function (request, reply) {
    console.log(request.body);
    reply.send("ok");
  });

  return server;
}
