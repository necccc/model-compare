import { Type } from "@sinclair/typebox";

export const config = {
  operationId: "deleteTask",
  method: "DELETE",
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
  const deleted = request.taskMap.delete(request.params.id);

  if (!deleted) {
    reply.code(404).send({ error: "Task not found" });
    return;
  }

  reply.code(204).send();
}
