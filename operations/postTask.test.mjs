import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, schema } from "./postTask.mjs";

test("postTask route configuration and TypeBox schema", () => {
  assert.equal(config.operationId, "postTask");
  assert.equal(config.method, "POST");
  assert.equal(config.url, "/tasks");
  assert.equal(schema.body.type, "object");
  assert.equal(schema.body.properties.dueDate.format, "date-time");
});

test("postTask stores a sanitized task and returns its UUID", async () => {
  const server = await build();
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: {
      taskName: "  Write tests  ",
      dueDate: "2026-12-30T12:00:00.000Z",
    },
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /text\/plain/);
  const id = response.body;
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

  const task = server.taskMap.get(id);
  assert.equal(task.taskName, "Write tests");
  assert.equal(task.status, "TODO");
  assert.ok(task.dueDate instanceof Date);
  assert.equal(task.dueDate.toISOString(), "2026-12-30T12:00:00.000Z");
  await server.close();
});

test("postTask rejects invalid input", async () => {
  const server = await build();
  const invalidPayloads = [
    { dueDate: "2026-12-30T12:00:00.000Z" },
    { taskName: "Missing due date" },
    { taskName: "   ", dueDate: "2026-12-30T12:00:00.000Z" },
    { taskName: "Invalid date", dueDate: "not-a-date" },
    { taskName: 42, dueDate: "2026-12-30T12:00:00.000Z" },
  ];

  for (const payload of invalidPayloads) {
    const response = await server.inject({
      method: "POST",
      url: "/tasks",
      payload,
    });
    assert.equal(response.statusCode, 400);
  }

  assert.equal(server.taskMap.size, 0);
  await server.close();
});
