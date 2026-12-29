import { randomUUID } from "node:crypto";
import { Type } from "@sinclair/typebox";

export const config = {
  operationId: "postTask",
  method: "POST",
  url: "/tasks",
};

export const schema = {
  body: Type.Object(
    {
      taskName: Type.String({ minLength: 1, pattern: "\\S" }),
      dueDate: Type.String({ format: "date-time" }),
    },
    { additionalProperties: false },
  ),
};

export async function errorhandler(error, request, reply) {
  reply.code(error.statusCode ?? 500).send(error);
}

export async function handler(request, reply) {
  const id = randomUUID();
  const task = {
    taskName: request.body.taskName.trim(),
    dueDate: new Date(request.body.dueDate),
    status: "TODO",
  };

  request.taskMap.set(id, task);
  reply.type("text/plain").send(id);
}
