import { Type } from "@sinclair/typebox";

/**
 * Route module for `GET /tasks/:id` (operation id: `getTask`).
 *
 * Every exported property is part of the Fastify route object, so the module
 * can be registered as a whole: `server.route(getTask)`.
 */

// uuids are hex groups, as produced by `randomUUID`.
const UUID_PATTERN = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

const STATUS_NAMES = {
  400: "Bad Request",
  404: "Not Found",
  405: "Method Not Allowed"
};

export const config = {
  method: "GET",
  url: "/tasks/:id",
  operationId: "getTask"
};

// Fastify reads `method` and `url` from the top level of a route object, so
// they are re-exported flat to keep the module directly registrable.
export const { method, url, operationId } = config;

export const schema = {
  params: Type.Object({
    id: Type.String({ pattern: UUID_PATTERN })
  })
};

/**
 * Shape a stored task for the response: the uuid is included, the due date is
 * serialised as an ISO datetime string, and the status defaults to TODO for
 * tasks stored without one.
 */
export function toTaskDto(id, task) {
  return {
    id,
    name: task.name,
    dueDate: task.dueDate.toISOString(),
    status: task.status ?? "TODO"
  };
}

export function handler(request, reply) {
  // uuids are stored in their canonical lower case form.
  const id = request.params.id.toLowerCase();
  const task = request.server.tasks.get(id);

  if (task === undefined) {
    throw notFoundError(id);
  }

  reply.status(200).send(toTaskDto(id, task));
}

export function errorHandler(error, request, reply) {
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;

  if (statusCode >= 500) {
    request.log.error(error);
    return reply.status(500).send({
      error: "Internal Server Error",
      message: "The task could not be read."
    });
  }

  const body = {
    error: STATUS_NAMES[statusCode] ?? error.name ?? "Error",
    message: error.message
  };

  if (Array.isArray(error.errors)) {
    body.details = error.errors.map((item) => `${item.instancePath || "params"} ${item.message}`);
  }

  return reply.status(statusCode).send(body);
}

function notFoundError(id) {
  const error = new Error(`task ${id} does not exist`);
  error.statusCode = 404;
  error.name = "NotFoundError";
  return error;
}
