import { randomUUID } from "node:crypto";
import { fastify } from "fastify";
import {
  TypeBoxValidatorCompiler,
  registerAjvFormats,
} from "@fastify/type-provider-typebox";
import { config, schema, errorHandler, handler } from "./operations/postTask.mjs";
import { config as getTaskConfig, schema as getTaskSchema, errorHandler as getTaskErrorHandler, handler as getTaskHandler } from "./operations/getTask.mjs";
import { config as updateTaskConfig, schema as updateTaskSchema, errorHandler as updateTaskErrorHandler, handler as updateTaskHandler } from "./operations/updateTask.mjs";
import { config as deleteTaskConfig, schema as deleteTaskSchema, errorHandler as deleteTaskErrorHandler, handler as deleteTaskHandler } from "./operations/deleteTask.mjs";

// Register the TypeBox string formats (date-time, ...) so schemas such as
// Type.DateTime() are validated at runtime.
registerAjvFormats();

export async function build(options = {}) {
  const server = fastify({
    genReqId: () => randomUUID(),
    requestIdHeader: "x-request-id",
    schemaCompiler: TypeBoxValidatorCompiler,
    ...options,
    ajv: {
      ...options.ajv,
      customOptions: {
        ...options.ajv?.customOptions,
        coerceTypes: false,
      },
    },
  });

  // In-memory task store: the Map is attached to the server instance
  // (server.tasks) and to the request object (request.tasks).
  const tasks = new Map();
  server.decorate("tasks", tasks);
  server.decorateRequest("tasks", { getter: () => tasks });

  const postTask = { ...config, schema, errorHandler, handler };
  server.route(postTask);

  const getTask = {
    ...getTaskConfig,
    schema: getTaskSchema,
    errorHandler: getTaskErrorHandler,
    handler: getTaskHandler,
  };
  server.route(getTask);

  const updateTask = {
    ...updateTaskConfig,
    schema: updateTaskSchema,
    errorHandler: updateTaskErrorHandler,
    handler: updateTaskHandler,
  };
  server.route(updateTask);

  const deleteTask = {
    ...deleteTaskConfig,
    schema: deleteTaskSchema,
    errorHandler: deleteTaskErrorHandler,
    handler: deleteTaskHandler,
  };
  server.route(deleteTask);

  server.post("/", function (request, reply) {
    console.log(request.body);
    reply.send("ok");
  });

  return server;
}
