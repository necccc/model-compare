import { Type } from "@sinclair/typebox";
import { toTaskDto } from "./getTask.mjs";

/**
 * Route module for `PUT /tasks/:id` (operation id: `putTask`).
 *
 * Every exported property is part of the Fastify route object, so the module
 * can be registered as a whole: `server.route(putTask)`.
 *
 * The endpoint updates a task identified by its uuid. Only `status` and
 * `dueDate` can be changed, and at least one of them must be present; every
 * other property of the stored task is left untouched.
 */

// uuids are hex groups, as produced by `randomUUID`.
const UUID_PATTERN = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

// The only statuses a task can have.
export const TASK_STATUSES = ["DONE", "TODO"];

const STATUS_NAMES = {
  400: "Bad Request",
  404: "Not Found",
  405: "Method Not Allowed"
};

export const config = {
  method: "PUT",
  url: "/tasks/:id",
  operationId: "putTask"
};

// Fastify reads `method` and `url` from the top level of a route object, so
// they are re-exported flat to keep the module directly registrable.
export const { method, url, operationId } = config;

export const schema = {
  params: Type.Object({
    id: Type.String({ pattern: UUID_PATTERN })
  }),
  body: Type.Object(
    {
      status: Type.Optional(Type.String({ enum: TASK_STATUSES })),
      dueDate: Type.Optional(Type.String({ format: "date-time" }))
    },
    { additionalProperties: false, minProperties: 1 }
  )
};

/**
 * Normalise the validated payload: keep only the fields that were sent, and
 * turn the JSON datetime string into a real `Date` instance.
 */
export function sanitizeUpdate(body) {
  const update = {};

  if (body.status !== undefined) {
    update.status = body.status;
  }

  if (body.dueDate !== undefined) {
    const dueDate = new Date(body.dueDate);
    if (Number.isNaN(dueDate.getTime())) {
      throw validationError(`body/dueDate is not a valid datetime: ${body.dueDate}`);
    }

    update.dueDate = dueDate;
  }

  if (Object.keys(update).length === 0) {
    throw validationError("body must contain status or dueDate");
  }

  return update;
}

export function handler(request, reply) {
  // uuids are stored in their canonical lower case form.
  const id = request.params.id.toLowerCase();
  const task = request.server.tasks.get(id);

  if (task === undefined) {
    throw notFoundError(id);
  }

  const update = sanitizeUpdate(request.body ?? {});

  if (update.status !== undefined) {
    task.status = update.status;
  }

  if (update.dueDate !== undefined) {
    task.dueDate = update.dueDate;
  }

  reply.status(200).send(toTaskDto(id, task));
}

export function errorHandler(error, request, reply) {
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;

  if (statusCode >= 500) {
    request.log.error(error);
    return reply.status(500).send({
      error: "Internal Server Error",
      message: "The task could not be updated."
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
    body.details = details.map((item) => `${item.instancePath || "body"} ${item.message}`);
  }

  return reply.status(statusCode).send(body);
}

function notFoundError(id) {
  const error = new Error(`task ${id} does not exist`);
  error.statusCode = 404;
  error.name = "NotFoundError";
  return error;
}

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.name = "ValidationError";
  return error;
}
