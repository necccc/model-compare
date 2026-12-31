import { Type } from "typebox";

// Operation id: getTask
export const config = {
  method: "GET",
  url: "/tasks/:id",
};

// UUID: a canonical v4 uuid pattern, validated at request time.
const UUID_PATTERN =
  "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";

export const schema = {
  params: Type.Object({
    id: Type.String({ pattern: UUID_PATTERN }),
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

  const task = request.tasks.get(id);
  if (!task) {
    reply.code(404).send({ status: 404, message: "task not found" });
    return;
  }

  reply.send({
    id,
    name: task.name,
    dueDate: task.dueDate.toISOString(),
    status: task.status,
  });
}
