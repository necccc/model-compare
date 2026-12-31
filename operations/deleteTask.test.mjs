import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "../app.mjs";

const server = await build();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function createTask(name = "Buy milk") {
  const dueDate = "2026-01-05T10:00:00.000Z";
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: { name, dueDate },
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.body, UUID_REGEX);
  return response.body;
}

test("DELETE /tasks/:id deletes a task by its uuid", async () => {
  const id = await createTask();
  assert.ok(server.tasks.get(id));

  const response = await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  assert.equal(response.statusCode, 204);
  assert.equal(response.body, "");
  assert.equal(server.tasks.get(id), undefined);
  assert.equal(server.tasks.has(id), false);
});

test("DELETE /tasks/:id keeps the deletion visible through GET", async () => {
  const id = await createTask();

  await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  const response = await server.inject({
    method: "GET",
    url: `/tasks/${id}`,
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().message, "task not found");
});

test("DELETE /tasks/:id deletes only the requested task", async () => {
  const otherId = await createTask("Other task");
  const id = await createTask();

  await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  assert.equal(server.tasks.has(id), false);
  const other = server.tasks.get(otherId);
  assert.ok(other);
  assert.equal(other.name, "Other task");
  assert.equal(other.status, "TODO");
});

test("DELETE /tasks/:id deletes a task that was updated", async () => {
  const id = await createTask();

  const update = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "DONE" },
  });

  assert.equal(update.statusCode, 200);

  const response = await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  assert.equal(response.statusCode, 204);
  assert.equal(server.tasks.get(id), undefined);
});

test("DELETE /tasks/:id returns 404 for a uuid that is not saved", async () => {
  const response = await server.inject({
    method: "DELETE",
    url: "/tasks/6f9b1c2e-0a3d-4c7e-8f1a-b2c3d4e5f6a7",
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().status, 404);
  assert.equal(response.json().message, "task not found");
});

test("DELETE /tasks/:id rejects an id that is not a uuid", async () => {
  const response = await server.inject({
    method: "DELETE",
    url: "/tasks/not-a-uuid",
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(response.json().errors.length >= 1);
});

test("DELETE /tasks/:id rejects an uppercase uuid", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "DELETE",
    url: `/tasks/${id.toUpperCase()}`,
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(server.tasks.get(id));
});

test("DELETE /tasks/:id is idempotent: a second delete returns 404", async () => {
  const id = await createTask();

  await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  const response = await server.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().message, "task not found");
});
