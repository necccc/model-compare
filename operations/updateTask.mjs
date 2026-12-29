import { Type } from "@sinclair/typebox";

export const config = {
  operationId: "updateTask",
  method: "PUT",
  url: "/tasks/:id",
};

export const schema = {
  params: Type.Object(
    {
      id: Type.String({
        pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
      }),
    },
    { additionalProperties: false },
  ),
  body: Type.Object(
    {
      status: Type.Optional(
        Type.Union([Type.Literal("DONE"), Type.Literal("TODO")]),
      ),
      dueDate: Type.Optional(Type.String({ format: "date-time" })),
    },
    { additionalProperties: false, minProperties: 1 },
  ),
};

export async function errorhandler(error, request, reply) {
  reply.code(error.statusCode ?? 500).send(error);
}

export async function handler(request, reply) {
  const task = request.taskMap.get(request.params.id);

  if (!task) {
    reply.code(404).send({ error: "Task not found" });
    return;
  }

  if (request.body.status) {
    task.status = request.body.status;
  }

  if (request.body.dueDate) {
    task.dueDate = new Date(request.body.dueDate);
  }

  request.taskMap.set(request.params.id, task);
  reply.send(task);
}
