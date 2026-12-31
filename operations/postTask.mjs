import { randomUUID } from "node:crypto";
import { Type } from "@sinclair/typebox";

/**
 * Route module for `POST /tasks` (operation id: `postTask`).
 *
 * Every exported property is part of the Fastify route object, so the module
 * can be registered as a whole: `server.route(postTask)`.
 */

const MAX_TASK_NAME_LENGTH = 200;

// The only statuses a task can have. When none is given, a new task starts as TODO.
export const TASK_STATUSES = ["DONE", "TODO"];

const STATUS_NAMES = {
  400: "Bad Request",
  404: "Not Found",
  405: "Method Not Allowed"
};

export const config = {
  method: "POST",
  url: "/tasks",
  operationId: "postTask"
};

// Fastify reads `method` and `url` from the top level of a route object, so
// they are re-exported flat to keep the module directly registrable.
export const { method, url, operationId } = config;

export const schema = {
  body: Type.Object(
    {
      name: Type.String({
        minLength: 1,
        maxLength: MAX_TASK_NAME_LENGTH,
        // No control characters: they carry no meaning in a task name.
        pattern: "^[^\\u0000-\\u001F]+$"
      }),
      dueDate: Type.String({ format: "date-time" }),
      status: Type.Optional(Type.String({ enum: TASK_STATUSES }))
    },
    { additionalProperties: false }
  )
};

/**
 * Normalise the validated payload: trim the name, turn the JSON datetime string
 * into a real `Date` instance, and default the status of a new task to TODO.
 */
export function sanitizeTask(body) {
  const name = body.name.trim();

  if (name.length === 0) {
    throw validationError("body/name cannot be blank after trimming");
  }

  const dueDate = new Date(body.dueDate);
  if (Number.isNaN(dueDate.getTime())) {
    throw validationError(`body/dueDate is not a valid datetime: ${body.dueDate}`);
  }

  return { name, dueDate, status: body.status ?? "TODO" };
}

export function handler(request, reply) {
  const tasks = request.server.tasks;
  const task = sanitizeTask(request.body);
  const id = randomUUID();

  tasks.set(id, task);

  reply.status(201).send(id);
}

export function errorHandler(error, request, reply) {
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;

  if (statusCode >= 500) {
    request.log.error(error);
    return reply.status(500).send({
      error: "Internal Server Error",
      message: "The task could not be created."
    });
  }

  const body = {
    error: STATUS_NAMES[statusCode] ?? error.name ?? "Error",
    message: error.message
  };

  if (Array.isArray(error.errors)) {
    body.details = error.errors.map((item) => `${item.instancePath || "body"} ${item.message}`);
  }

  return reply.status(statusCode).send(body);
}

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.name = "ValidationError";
  return error;
}
