import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { build } from "../app.mjs";
import * as deleteTaskModule from "./deleteTask.mjs";
import { deleteTask, schema, errorHandler, handler } from "./deleteTask.mjs";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function post(server, payload) {
  return server.inject({
    method: "POST",
    url: "/tasks",
    payload,
    headers: {
      "content-type": "application/json",
    },
  });
}

function get(server, uuid) {
  return server.inject({
    method: "GET",
    url: `/tasks/${uuid}`,
  });
}

function del(server, uuid) {
  return server.inject({
    method: "DELETE",
    url: `/tasks/${uuid}`,
  });
}

async function createTask(server, payload = {}) {
  const response = await post(server, {
    name: "Write tests",
    dueDate: "2026-12-31T23:59:59.000Z",
    ...payload,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.match(response.body, uuidPattern);
  return response.body;
}

test("deleteTask module exports config, schema, errorhandler and handler", () => {
  assert.equal(deleteTaskModule.method, "DELETE");
  assert.equal(deleteTaskModule.url, "/tasks/:uuid");
  assert.equal(deleteTaskModule.operationId, "deleteTask");
  assert.equal(deleteTaskModule.config.operationId, "deleteTask");
  assert.equal(typeof deleteTaskModule.schema.params, "object");
  assert.equal(deleteTaskModule.schema.params.type, "object");
  assert.equal(
    typeof deleteTaskModule.schema.params.properties.uuid,
    "object",
  );
  assert.equal(deleteTaskModule.schema.params.properties.uuid.type, "string");
  assert.equal(
    deleteTaskModule.schema.params.properties.uuid.format,
    "uuid",
  );
  assert.deepEqual(deleteTaskModule.schema.params.required, ["uuid"]);
  assert.equal(deleteTaskModule.schema.response[204].type, "null");
  assert.equal(typeof deleteTaskModule.errorHandler, "function");
  assert.equal(typeof deleteTaskModule.errorhandler, "function");
  assert.equal(typeof deleteTaskModule.handler, "function");
  assert.equal(typeof deleteTaskModule.routeHandler, "function");

  assert.equal(deleteTask.method, "DELETE");
  assert.equal(deleteTask.url, "/tasks/:uuid");
  assert.equal(deleteTask.config.operationId, "deleteTask");
  assert.equal(deleteTask.schema, schema);
  assert.equal(deleteTask.errorHandler, errorHandler);
  assert.equal(deleteTask.errorhandler, errorHandler);
  assert.equal(deleteTask.handler, handler);
});

test("DELETE /tasks/:uuid deletes the task and returns 204", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    assert.ok(server.tasks.has(uuid));
    assert.equal(server.tasks.size, 1);

    const response = await del(server, uuid);

    assert.equal(response.statusCode, 204);
    assert.equal(response.body, "");

    // The task must be removed from the store.
    assert.equal(server.tasks.size, 0);
    assert.equal(server.tasks.has(uuid), false);

    // A subsequent GET must report the task as not found.
    const getResponse = await get(server, uuid);
    assert.equal(getResponse.statusCode, 404);
    assert.match(getResponse.body, /not found/i);
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid only deletes the specified task", async () => {
  const server = await build({ logger: false });

  try {
    const first = await createTask(server, { name: "First task" });
    const second = await createTask(server, { name: "Second task" });

    const response = await del(server, first);

    assert.equal(response.statusCode, 204);
    assert.equal(server.tasks.size, 1);
    assert.equal(server.tasks.has(first), false);
    assert.equal(server.tasks.has(second), true);
    assert.equal(server.tasks.get(second).name, "Second task");

    // The surviving task is still retrievable.
    const getResponse = await get(server, second);
    assert.equal(getResponse.statusCode, 200);
    assert.equal(JSON.parse(getResponse.body).name, "Second task");
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid is case-insensitive for the stored uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const upperUuid = uuid.toUpperCase();

    const response = await del(server, upperUuid);

    assert.equal(response.statusCode, 204);
    assert.equal(server.tasks.size, 0);
    assert.equal(server.tasks.has(uuid), false);
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid returns 404 for an unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const unknownUuid = randomUUID();
    assert.notEqual(unknownUuid, uuid);

    const response = await del(server, unknownUuid);

    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
    assert.equal(server.tasks.size, 1, "unknown delete must not remove tasks");
    assert.ok(server.tasks.has(uuid));
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid returns 404 for a well-formed but unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const response = await del(
      server,
      "11111111-2222-3333-4444-555555555555",
    );
    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
    assert.equal(server.tasks.size, 0);
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid returns 404 on a second delete of the same task", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const first = await del(server, uuid);
    assert.equal(first.statusCode, 204);
    assert.equal(server.tasks.size, 0);

    const second = await del(server, uuid);
    assert.equal(second.statusCode, 404);
    assert.match(second.body, /not found/i);
  } finally {
    await server.close();
  }
});

test("DELETE /tasks/:uuid returns 400 for a malformed uuid", async () => {
  const server = await build({ logger: false });

  try {
    const cases = [
      "not-a-uuid",
      "123",
      "11111111-2222-3333-4444-55555555555",
      "11111111-2222-3333-4444-5555555555555",
      "g1111111-2222-3333-4444-555555555555",
    ];

    for (const uuid of cases) {
      const response = await del(server, uuid);
      assert.equal(response.statusCode, 400, `uuid: ${uuid}`);
      assert.match(response.body, /must be a valid uuid|uuid/i);
    }
    assert.equal(server.tasks.size, 0, "malformed uuid must not create a task");
  } finally {
    await server.close();
  }
});

test("errorHandler formats validation errors as 400 and other errors as 500", () => {
  const validationError = {
    message: "params/uuid must match pattern",
    validation: [
      {
        instancePath: "/uuid",
        message: "must match pattern",
      },
    ],
  };

  let statusCode;
  let body;
  const reply = {
    sent: false,
    status(code) {
      statusCode = code;
      return this;
    },
    send(payload) {
      body = payload;
      this.sent = true;
      return this;
    },
  };

  errorHandler(validationError, {}, reply);
  assert.equal(statusCode, 400);
  assert.equal(body.error, "Bad Request");
  assert.deepEqual(body.details, validationError.validation);

  const reply500 = {
    sent: false,
    status(code) {
      statusCode = code;
      return this;
    },
    send(payload) {
      body = payload;
      this.sent = true;
      return this;
    },
  };

  errorHandler(new Error("boom"), {}, reply500);
  assert.equal(statusCode, 500);
  assert.equal(body.error, "Internal Server Error");
});

test("handler deletes a stored task and returns 204", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Direct",
    dueDate: new Date("2026-06-15T12:00:00Z"),
    status: "TODO",
  });

  const reply = {
    statusCode: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ params: { uuid }, tasks }, reply);

  assert.equal(reply.statusCode, 204);
  assert.equal(tasks.has(uuid), false);
  assert.equal(tasks.size, 0);
});

test("handler returns 404 when the task is not found", () => {
  const tasks = new Map();
  const uuid = randomUUID();

  const reply = {
    statusCode: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ params: { uuid }, tasks }, reply);

  assert.equal(reply.statusCode, 404);
  assert.match(reply.sentValue.message, /not found/i);
});

test("handler rejects a malformed uuid with a 400", () => {
  const tasks = new Map();

  const reply = {
    statusCode: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ params: { uuid: "not-a-uuid" }, tasks }, reply);

  assert.equal(reply.statusCode, 400);
  assert.match(reply.sentValue.message, /valid uuid/i);
});

test("handler uses request.server.tasks when available", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Server task",
    dueDate: new Date("2026-06-15T12:00:00Z"),
    status: "TODO",
  });

  const reply = {
    statusCode: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ params: { uuid }, server: { tasks } }, reply);

  assert.equal(reply.statusCode, 204);
  assert.equal(tasks.has(uuid), false);
});

test("handler is case-insensitive for the stored uuid", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Upper",
    dueDate: new Date("2026-06-15T12:00:00Z"),
    status: "TODO",
  });

  const reply = {
    statusCode: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ params: { uuid: uuid.toUpperCase() }, tasks }, reply);

  assert.equal(reply.statusCode, 204);
  assert.equal(tasks.has(uuid), false);
});
