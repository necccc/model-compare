import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, schema } from "./deleteTask.mjs";

async function createTask(server) {
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: {
      taskName: "Delete tests",
      dueDate: "2026-12-30T12:00:00.000Z",
    },
  });
  assert.equal(response.statusCode, 200);
  return response.body;
}

test("deleteTask route configuration and TypeBox schema", () => {
  assert.equal(config.operationId, "deleteTask");
  assert.equal(config.method, "DELETE");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(schema.params.type, "object");
  assert.equal(schema.params.properties.id.type, "string");
  assert.match(schema.params.properties.id.pattern, /0-9a-f/);
});

test("deleteTask deletes a task by UUID", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    assert.equal(server.taskMap.has(id), true);

    const response = await server.inject({
      method: "DELETE",
      url: `/tasks/${id}`,
    });

    assert.equal(response.statusCode, 204);
    assert.equal(response.body, "");
    assert.equal(server.taskMap.has(id), false);

    const getResponse = await server.inject({
      method: "GET",
      url: `/tasks/${id}`,
    });
    assert.equal(getResponse.statusCode, 404);
  } finally {
    await server.close();
  }
});

test("deleteTask returns 404 for an unknown UUID", async () => {
  const server = await build();

  try {
    const response = await server.inject({
      method: "DELETE",
      url: "/tasks/00000000-0000-0000-0000-000000000000",
    });

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), { error: "Task not found" });
  } finally {
    await server.close();
  }
});

test("deleteTask rejects an invalid UUID", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    const response = await server.inject({
      method: "DELETE",
      url: "/tasks/not-a-uuid",
    });

    assert.equal(response.statusCode, 400);
    assert.equal(server.taskMap.has(id), true);
  } finally {
    await server.close();
  }
});
