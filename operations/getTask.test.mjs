import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, schema } from "./getTask.mjs";

test("getTask route configuration and TypeBox schema", () => {
  assert.equal(config.operationId, "getTask");
  assert.equal(config.method, "GET");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(schema.params.type, "object");
  assert.equal(schema.params.properties.id.type, "string");
});

test("getTask returns the task stored under its UUID", async () => {
  const server = await build();

  try {
    const postResponse = await server.inject({
      method: "POST",
      url: "/tasks",
      payload: {
        taskName: "  Write tests  ",
        dueDate: "2026-12-30T12:00:00.000Z",
      },
    });
    assert.equal(postResponse.statusCode, 200);

    const response = await server.inject({
      method: "GET",
      url: `/tasks/${postResponse.body}`,
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      taskName: "Write tests",
      dueDate: "2026-12-30T12:00:00.000Z",
      status: "TODO",
    });
  } finally {
    await server.close();
  }
});

test("getTask returns 404 for an unknown UUID", async () => {
  const server = await build();

  try {
    const response = await server.inject({
      method: "GET",
      url: "/tasks/00000000-0000-0000-0000-000000000000",
    });

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), { error: "Task not found" });
  } finally {
    await server.close();
  }
});

test("getTask rejects an invalid UUID", async () => {
  const server = await build();

  try {
    const response = await server.inject({
      method: "GET",
      url: "/tasks/not-a-uuid",
    });

    assert.equal(response.statusCode, 400);
  } finally {
    await server.close();
  }
});
