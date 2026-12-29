import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, schema } from "./updateTask.mjs";

async function createTask(server) {
  const response = await server.inject({
    method: "POST",
    url: "/tasks",
    payload: {
      taskName: "Write tests",
      dueDate: "2026-12-30T12:00:00.000Z",
    },
  });
  assert.equal(response.statusCode, 200);
  return response.body;
}

test("updateTask route configuration and TypeBox schema", () => {
  assert.equal(config.operationId, "updateTask");
  assert.equal(config.method, "PUT");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(schema.params.type, "object");
  assert.equal(schema.body.type, "object");
  assert.equal(schema.body.minProperties, 1);
});

test("updateTask updates a task status by UUID", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    const response = await server.inject({
      method: "PUT",
      url: `/tasks/${id}`,
      payload: { status: "DONE" },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      taskName: "Write tests",
      dueDate: "2026-12-30T12:00:00.000Z",
      status: "DONE",
    });
    assert.equal(server.taskMap.get(id).status, "DONE");
  } finally {
    await server.close();
  }
});

test("updateTask updates a task due date by UUID", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    const response = await server.inject({
      method: "PUT",
      url: `/tasks/${id}`,
      payload: { dueDate: "2027-01-15T09:30:00.000Z" },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      taskName: "Write tests",
      dueDate: "2027-01-15T09:30:00.000Z",
      status: "TODO",
    });
    assert.ok(server.taskMap.get(id).dueDate instanceof Date);
    assert.equal(
      server.taskMap.get(id).dueDate.toISOString(),
      "2027-01-15T09:30:00.000Z",
    );
  } finally {
    await server.close();
  }
});

test("updateTask can update status and due date together", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    const response = await server.inject({
      method: "PUT",
      url: `/tasks/${id}`,
      payload: {
        status: "DONE",
        dueDate: "2027-02-01T10:00:00.000Z",
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, "DONE");
    assert.equal(response.json().dueDate, "2027-02-01T10:00:00.000Z");
  } finally {
    await server.close();
  }
});

test("updateTask returns 404 for an unknown UUID", async () => {
  const server = await build();

  try {
    const response = await server.inject({
      method: "PUT",
      url: "/tasks/00000000-0000-0000-0000-000000000000",
      payload: { status: "DONE" },
    });

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), { error: "Task not found" });
  } finally {
    await server.close();
  }
});

test("updateTask rejects invalid input", async () => {
  const server = await build();

  try {
    const id = await createTask(server);
    const invalidPayloads = [
      {},
      { status: "IN_PROGRESS" },
      { status: "done" },
      { dueDate: "not-a-date" },
      { taskName: "Changed name" },
    ];

    for (const payload of invalidPayloads) {
      const response = await server.inject({
        method: "PUT",
        url: `/tasks/${id}`,
        payload,
      });
      assert.equal(response.statusCode, 400);
    }

    const invalidUuidResponse = await server.inject({
      method: "PUT",
      url: "/tasks/not-a-uuid",
      payload: { status: "DONE" },
    });
    assert.equal(invalidUuidResponse.statusCode, 400);

    assert.equal(server.taskMap.get(id).status, "TODO");
    assert.equal(
      server.taskMap.get(id).dueDate.toISOString(),
      "2026-12-30T12:00:00.000Z",
    );
  } finally {
    await server.close();
  }
});
