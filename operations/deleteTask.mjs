import { Type } from "@sinclair/typebox";

/**
 * Route module for `DELETE /tasks/:id` (operation id: `deleteTask`).
 *
 * Every exported property is part of the Fastify route object, so the module
 * can be registered as a whole: `server.route(deleteTask)`.
 *
 * The endpoint removes the task identified by its uuid from the in-memory
 * store. A successful deletion is answered with `204 No Content`; a uuid that
 * has no task stored under it is answered with `404 Not Found`.
 */

// uuids are hex groups, as produced by `randomUUID`.
const UUID_PATTERN = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

const STATUS_NAMES = {
  400: "Bad Request",
  404: "Not Found",
  405: "Method Not Allowed"
};

export const config = {
  method: "DELETE",
  url: "/tasks/:id",
  operationId: "deleteTask"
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
 * Remove the task from the store. The uuid is matched case insensitively: uuids
 * are stored in their canonical lower case form.
 */
export function removeTask(tasks, id) {
  const key = id.toLowerCase();

  if (!tasks.has(key)) {
    throw notFoundError(key);
  }

  tasks.delete(key);

  return key;
}

export function handler(request, reply) {
  removeTask(request.server.tasks, request.params.id);

  reply.status(204).send();
}

export function errorHandler(error, request, reply) {
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;

  if (statusCode >= 500) {
    request.log.error(error);
    return reply.status(500).send({
      error: "Internal Server Error",
      message: "The task could not be deleted."
    });
  }

  const body = {
    error: STATUS_NAMES[statusCode] ?? error.name ?? "Error",
    message: error.message
  };

  // Schema failures are reported by Fastify as `error.validation`, errors
  // thrown by the handler itself may carry their own `errors` list.
  const details = Array.isArray(error.errors) ? error.errors : error.validation;

  if (Array.isArray(details)) {
    body.details = details.map((item) => `${item.instancePath || "params"} ${item.message}`);
  }

  return reply.status(statusCode).send(body);
}

function notFoundError(id) {
  const error = new Error(`task ${id} does not exist`);
  error.statusCode = 404;
  error.name = "NotFoundError";
  return error;
}
