import { Type } from "@sinclair/typebox";

export const config = {
  operationId: "getTask",
  method: "GET",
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

  reply.send(task);
}
