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

test("POST /tasks saves a new task with the status TODO", async () => {
  const id = await createTask();
  assert.equal(server.tasks.get(id).status, "TODO");
});

test("PATCH /tasks/:id updates a task by its status", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "DONE" },
  });

  assert.equal(response.statusCode, 200);
  const task = response.json();
  assert.equal(task.id, id);
  assert.equal(task.name, "Buy milk");
  assert.equal(task.dueDate, "2026-01-05T10:00:00.000Z");
  assert.equal(task.status, "DONE");
  assert.equal(server.tasks.get(id).status, "DONE");
});

test("PATCH /tasks/:id updates a task by its due date", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { dueDate: "2026-02-10T09:30:00.000Z" },
  });

  assert.equal(response.statusCode, 200);
  const task = response.json();
  assert.equal(task.dueDate, "2026-02-10T09:30:00.000Z");
  assert.equal(task.status, "TODO");

  const saved = server.tasks.get(id);
  assert.ok(saved.dueDate instanceof Date);
  assert.equal(saved.dueDate.toISOString(), "2026-02-10T09:30:00.000Z");
});

test("PATCH /tasks/:id updates the status and the due date together", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "DONE", dueDate: "2026-03-01T00:00:00.000Z" },
  });

  assert.equal(response.statusCode, 200);
  const task = response.json();
  assert.equal(task.status, "DONE");
  assert.equal(task.dueDate, "2026-03-01T00:00:00.000Z");
});

test("PATCH /tasks/:id keeps the update visible through GET", async () => {
  const id = await createTask();

  await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "DONE", dueDate: "2026-04-15T12:00:00.000Z" },
  });

  const response = await server.inject({
    method: "GET",
    url: `/tasks/${id}`,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, "DONE");
  assert.equal(response.json().dueDate, "2026-04-15T12:00:00.000Z");
});

test("PATCH /tasks/:id leaves other saved tasks untouched", async () => {
  const otherId = await createTask("Other task");
  const id = await createTask();

  await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "DONE" },
  });

  const other = server.tasks.get(otherId);
  assert.equal(other.name, "Other task");
  assert.equal(other.status, "TODO");
});

test("PATCH /tasks/:id returns 404 for a uuid that is not saved", async () => {
  const response = await server.inject({
    method: "PATCH",
    url: "/tasks/6f9b1c2e-0a3d-4c7e-8f1a-b2c3d4e5f6a7",
    payload: { status: "DONE" },
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().status, 404);
  assert.equal(response.json().message, "task not found");
});

test("PATCH /tasks/:id rejects an id that is not a uuid", async () => {
  const response = await server.inject({
    method: "PATCH",
    url: "/tasks/not-a-uuid",
    payload: { status: "DONE" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.ok(response.json().errors.length >= 1);
});

test("PATCH /tasks/:id rejects an uppercase uuid", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id.toUpperCase()}`,
    payload: { status: "DONE" },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
});

test("PATCH /tasks/:id rejects an update that changes nothing", async () => {
  const id = await createTask();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: {},
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().status, 400);
  assert.equal(response.json().message, "nothing to update");
});

test("PATCH /tasks/:id rejects a status that is neither TODO nor DONE", async () => {
  const id = await createTask();
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { status: "PENDING" },
  });

  assert.equal(response.statusCode, 400);
  assert.ok(response.json().errors.length >= 1);
  assert.equal(server.tasks.size, sizeBefore);
  assert.equal(server.tasks.get(id).status, "TODO");
});

test("PATCH /tasks/:id rejects an invalid due date", async () => {
  const id = await createTask();
  const savedDue = server.tasks.get(id).dueDate.toISOString();

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { dueDate: "not-a-date" },
  });

  assert.equal(response.statusCode, 400);
  assert.ok(response.json().errors.length >= 1);
  assert.equal(server.tasks.get(id).dueDate.toISOString(), savedDue);
});

test("PATCH /tasks/:id rejects a due date that is not a string", async () => {
  const id = await createTask();
  const sizeBefore = server.tasks.size;

  const response = await server.inject({
    method: "PATCH",
    url: `/tasks/${id}`,
    payload: { dueDate: 1700000000000 },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(server.tasks.size, sizeBefore);
});
