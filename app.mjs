import { randomUUID } from "node:crypto";
import { fastify } from "fastify";
import * as postTask from "./operations/postTask.mjs";
import * as getTask from "./operations/getTask.mjs";
import * as updateTask from "./operations/updateTask.mjs";
import * as deleteTask from "./operations/deleteTask.mjs";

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
        removeAdditional: false,
      },
    },
  });

  server.post("/", function (request, reply) {
    console.log(request.body);
    reply.send("ok");
  });

  const taskMap = new Map();
  server.decorate("taskMap", taskMap);
  server.decorateRequest("taskMap", {
    getter() {
      return this.server.taskMap;
    },
  });

  server.route({
    ...postTask.config,
    schema: postTask.schema,
    errorHandler: postTask.errorhandler,
    handler: postTask.handler,
  });

  server.route({
    ...getTask.config,
    schema: getTask.schema,
    errorHandler: getTask.errorhandler,
    handler: getTask.handler,
  });

  server.route({
    ...updateTask.config,
    schema: updateTask.schema,
    errorHandler: updateTask.errorhandler,
    handler: updateTask.handler,
  });

  server.route({
    ...deleteTask.config,
    schema: deleteTask.schema,
    errorHandler: deleteTask.errorhandler,
    handler: deleteTask.handler,
  });

  return server;
}
