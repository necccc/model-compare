import { Type } from "typebox";

// Operation id: updateTask
export const config = {
  method: "PATCH",
  url: "/tasks/:id",
};

// UUID: a canonical v4 uuid pattern, validated at request time.
const UUID_PATTERN =
  "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";

// Saved tasks are tracked with a status: TODO or DONE.
export const STATUS_VALUES = ["TODO", "DONE"];

export const schema = {
  params: Type.Object({
    id: Type.String({ pattern: UUID_PATTERN }),
  }),
  body: Type.Object({
    // Both fields are optional; an update that changes nothing is rejected.
    status: Type.Optional(Type.String({ enum: STATUS_VALUES })),
    dueDate: Type.Optional(Type.String({ format: "date-time" })),
  }),
};

export function errorHandler(error, request, reply) {
  if (Array.isArray(error?.validation)) {
    reply.code(400).send({ status: 400, errors: error.validation });
    return;
  }

  const statusCode = error?.statusCode ?? 500;
  reply.code(statusCode).send({ status: statusCode, message: error.message });
}

export function handler(request, reply) {
  const { id } = request.params;
  const { status, dueDate } = request.body;

  // A task can be updated by its status, or by its due date.
  if (status === undefined && dueDate === undefined) {
    reply.code(400).send({ status: 400, message: "nothing to update" });
    return;
  }

  const task = request.tasks.get(id);
  if (!task) {
    reply.code(404).send({ status: 404, message: "task not found" });
    return;
  }

  if (status !== undefined) {
    task.status = status;
  }

  if (dueDate !== undefined) {
    const due = new Date(dueDate);
    if (Number.isNaN(due.getTime())) {
      reply.code(400).send({ status: 400, message: "invalid task input" });
      return;
    }
    task.dueDate = due;
  }

  reply.send({
    id,
    name: task.name,
    dueDate: task.dueDate.toISOString(),
    status: task.status,
  });
}
