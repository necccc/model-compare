import { randomUUID } from "node:crypto";
import { Type } from "@sinclair/typebox";

export const method = "POST";
export const url = "/tasks";
export const operationId = "postTask";
// Alias for consumers that expect operationID (capitalisation variant).
export const operationID = operationId;

export const config = {
  operationId,
};

export const schema = {
  operationId,
  body: Type.Object(
    {
      name: Type.String({
        description: "The name of the task",
        minLength: 1,
        maxLength: 255,
      }),
      dueDate: Type.String({
        description: "The due date of the task as a JSON datetime",
        format: "date-time",
      }),
      status: Type.Optional(
        Type.String({
          description: "The status of the task",
          enum: ["DONE", "TODO"],
        }),
      ),
    },
    {
      additionalProperties: false,
      required: ["name", "dueDate"],
    },
  ),
  response: {
    200: Type.String({
      description: "The uuid of the created task",
    }),
  },
};

export function errorHandler(error, request, reply) {
  if (reply.sent) {
    return;
  }

  if (error.validation) {
    reply.status(400).send({
      error: "Bad Request",
      message: error.message,
      details: error.validation,
    });
    return;
  }

  if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
    reply.status(error.statusCode).send({
      error: error.message,
      message: error.message,
    });
    return;
  }

  reply.status(500).send({
    error: "Internal Server Error",
    message: error.message,
  });
}

// Alias with the lower-case spelling used in the task description.
export const errorhandler = errorHandler;

export function handler(request, reply) {
  const body = request.body ?? {};

  // Sanitation: trim strings and validate the shape again, even though
  // the schema already rejected most invalid input.
  if (typeof body.name !== "string") {
    return reply.status(400).send({
      error: "Bad Request",
      message: "name must be a string",
    });
  }

  const name = body.name.trim();

  if (name.length === 0) {
    return reply.status(400).send({
      error: "Bad Request",
      message: "name must not be empty",
    });
  }

  if (typeof body.dueDate !== "string") {
    return reply.status(400).send({
      error: "Bad Request",
      message: "dueDate must be a string",
    });
  }

  const dueDateValue = new Date(body.dueDate.trim());

  if (Number.isNaN(dueDateValue.getTime())) {
    return reply.status(400).send({
      error: "Bad Request",
      message: "dueDate must be a valid datetime",
    });
  }

  // status is optional: default to TODO, only accept DONE or TODO.
  let status = "TODO";
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !["DONE", "TODO"].includes(body.status.trim())) {
      return reply.status(400).send({
        error: "Bad Request",
        message: "status must be one of DONE or TODO",
      });
    }
    status = body.status.trim();
  }

  // The map is registered on the Fastify server (see app.mjs) and is
  // accessed through the request object. Fall back to the instance
  // binding (`this`) when the request decoration is not available.
  const store =
    request.server?.tasks ?? request.tasks ?? this?.tasks ?? null;

  if (!store) {
    return reply.status(500).send({
      error: "Internal Server Error",
      message: "task store is not available",
    });
  }

  const id = randomUUID();

  store.set(id, {
    name,
    dueDate: dueDateValue,
    status,
  });

  return reply.type("text/plain").send(id);
}

export const routeHandler = handler;

// The bundle of every route property, usable directly with
// `server.route(postTask)`. The individual exports above are also
// available as `import * as postTask from './operations/postTask.mjs'`.
export const postTask = {
  method,
  url,
  operationId,
  operationID,
  config,
  schema,
  errorHandler,
  errorhandler,
  handler,
  routeHandler,
};

export default postTask;
