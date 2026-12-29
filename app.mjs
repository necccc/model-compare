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
        // Reject unknown properties instead of silently stripping them,
        // so the TypeBox `additionalProperties: false` schema is enforced.
        removeAdditional: false,
      },
    },
  });

  // In-memory task store. Registered on the Fastify server and made
  // available through the request object via the onRequest hook.
  const tasks = new Map();
  server.decorate("tasks", tasks);
  server.decorateRequest("tasks", null);
  server.addHook("onRequest", (request, reply, done) => {
    request.tasks = server.tasks;
    done();
  });

  server.post("/", function (request, reply) {
    console.log(request.body);
    reply.send("ok");
  });

  server.route(postTask);
  server.route(getTask);
  server.route(updateTask);
  server.route(deleteTask);

  return server;
}
