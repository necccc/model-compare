import { randomUUID } from "node:crypto";
import { Type } from "typebox";

// Operation id: postTask
export const config = {
  method: "POST",
  url: "/tasks",
};

// JSON datetime: an ISO 8601 date-time string, validated by the registered
// "date-time" string format.
export const schema = {
  body: Type.Object({
    name: Type.String({ minLength: 1 }),
    dueDate: Type.String({ format: "date-time" }),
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
  const { name, dueDate } = request.body;

  // Sanitation: trim the task name and normalize the due date to a Date.
  const taskName = name.trim();
  const due = new Date(dueDate);

  if (!taskName || Number.isNaN(due.getTime())) {
    reply.code(400).send({ status: 400, message: "invalid task input" });
    return;
  }

  const id = randomUUID();
  // A new task starts with the status TODO.
  request.tasks.set(id, { name: taskName, dueDate: due, status: "TODO" });
  reply.send(id);
}
