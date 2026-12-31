import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "../app.mjs";

const server = await build();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("POST /tasks saves the task keyed by a returned uuid", async () => {
  const dueDate = "2026-01-05T10:00:00.000Z";
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "Buy milk", dueDate },
  });

  assert.equal(response.statusCode, 200);

  const id = response.body;
  assert.match(id, UUID_REGEX);

  const saved = server.tasks.get(id);
  assert.ok(saved);
  assert.equal(saved.name, "Buy milk");
  assert.ok(saved.dueDate instanceof Date);
  assert.equal(saved.dueDate.toISOString(), dueDate);
});

test("POST /tasks trims whitespace from the task name", async () => {
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "  trim this task  ", dueDate: "2026-01-05T10:00:00.000Z" },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(server.tasks.get(response.body).name, "trim this task");
});

test("POST /tasks rejects a task without a name", async () => {
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { dueDate: "2026-01-05T10:00:00.000Z" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(response.json().errors.length >= 1);
  assert.equal(server.tasks.size, sizeBefore);
});

test("POST /tasks rejects a task without a due date", async () => {
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "Buy milk" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(response.json().errors.length >= 1);
  assert.equal(server.tasks.size, sizeBefore);
});

test("POST /tasks rejects an invalid due date", async () => {
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "Buy milk", dueDate: "not-a-date" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(response.json().errors.length >= 1);
  assert.equal(server.tasks.size, sizeBefore);
});

test("POST /tasks rejects a whitespace-only task name", async () => {
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "   ", dueDate: "2026-01-05T10:00:00.000Z" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(server.tasks.size, sizeBefore);
});

test("POST /tasks rejects a due date that is not a string", async () => {
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name: "Buy milk", dueDate: 1700000000000 },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(server.tasks.size, sizeBefore);
});
