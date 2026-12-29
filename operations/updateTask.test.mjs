import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { build } from "../app.mjs";
import * as updateTaskModule from "./updateTask.mjs";
import { updateTask, schema, errorHandler, handler } from "./updateTask.mjs";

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

function put(server, uuid, payload) {
  return server.inject({
    method: "PUT",
    url: `/tasks/${uuid}`,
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

async function createTask(server, payload = {}) {
  const response = await post(server, {
    name: "Write tests",
    dueDate: "2026-12-31T23:59:59.000Z",
    status: "TODO",
    ...payload,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.match(response.body, uuidPattern);
  return response.body;
}

test("updateTask module exports config, schema, errorhandler and handler", () => {
  assert.equal(updateTaskModule.method, "PUT");
  assert.equal(updateTaskModule.url, "/tasks/:uuid");
  assert.equal(updateTaskModule.operationId, "updateTask");
  assert.equal(updateTaskModule.config.operationId, "updateTask");
  assert.equal(typeof updateTaskModule.schema.params, "object");
  assert.equal(updateTaskModule.schema.params.type, "object");
  assert.equal(
    typeof updateTaskModule.schema.params.properties.uuid,
    "object",
  );
  assert.equal(updateTaskModule.schema.params.properties.uuid.type, "string");
  assert.equal(
    updateTaskModule.schema.params.properties.uuid.format,
    "uuid",
  );
  assert.deepEqual(updateTaskModule.schema.params.required, ["uuid"]);
  assert.equal(typeof updateTaskModule.schema.body, "object");
  assert.equal(updateTaskModule.schema.body.type, "object");
  assert.equal(typeof updateTaskModule.schema.body.properties.status, "object");
  assert.equal(
    updateTaskModule.schema.body.properties.status.type,
    "string",
  );
  assert.deepEqual(
    updateTaskModule.schema.body.properties.status.enum,
    ["DONE", "TODO"],
  );
  assert.equal(typeof updateTaskModule.schema.body.properties.dueDate, "object");
  assert.equal(updateTaskModule.schema.body.properties.dueDate.type, "string");
  assert.equal(
    updateTaskModule.schema.body.properties.dueDate.format,
    "date-time",
  );
  // Both fields are optional (Type.Optional), so no required array
  // is generated; an empty body is rejected by the handler instead.
  assert.ok(
    !updateTaskModule.schema.body.required ||
      updateTaskModule.schema.body.required.length === 0,
  );
  assert.equal(
    typeof updateTaskModule.schema.response[200].properties.name,
    "object",
  );
  assert.equal(
    typeof updateTaskModule.schema.response[200].properties.status,
    "object",
  );
  assert.deepEqual(
    updateTaskModule.schema.response[200].properties.status.enum,
    ["DONE", "TODO"],
  );
  assert.equal(
    typeof updateTaskModule.schema.response[200].properties.dueDate,
    "object",
  );
  assert.deepEqual(
    updateTaskModule.schema.response[200].required,
    ["name", "dueDate", "status"],
  );
  assert.equal(typeof updateTaskModule.errorHandler, "function");
  assert.equal(typeof updateTaskModule.errorhandler, "function");
  assert.equal(typeof updateTaskModule.handler, "function");
  assert.equal(typeof updateTaskModule.routeHandler, "function");

  assert.equal(updateTask.method, "PUT");
  assert.equal(updateTask.url, "/tasks/:uuid");
  assert.equal(updateTask.config.operationId, "updateTask");
  assert.equal(updateTask.schema, schema);
  assert.equal(updateTask.errorHandler, errorHandler);
  assert.equal(updateTask.errorhandler, errorHandler);
  assert.equal(updateTask.handler, handler);
});

test("PUT /tasks/:uuid updates the status to DONE and preserves name and dueDate", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const response = await put(server, uuid, { status: "DONE" });

    assert.equal(response.statusCode, 200, response.body);
    assert.match(response.headers["content-type"], /application\/json/);

    const body = JSON.parse(response.body);
    assert.equal(body.name, "Write tests");
    assert.equal(body.status, "DONE");
    assert.equal(body.dueDate, "2026-12-31T23:59:59.000Z");

    const stored = server.tasks.get(uuid);
    assert.ok(stored);
    assert.equal(stored.status, "DONE");
    assert.ok(stored.dueDate instanceof Date);
    assert.equal(stored.dueDate.toISOString(), "2026-12-31T23:59:59.000Z");
    assert.equal(stored.name, "Write tests");

    // GET must reflect the update.
    const getResponse = await get(server, uuid);
    assert.equal(getResponse.statusCode, 200);
    assert.equal(JSON.parse(getResponse.body).status, "DONE");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid can change DONE back to TODO", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server, { status: "DONE" });

    const response = await put(server, uuid, { status: "TODO" });

    assert.equal(response.statusCode, 200, response.body);
    assert.equal(JSON.parse(response.body).status, "TODO");
    assert.equal(server.tasks.get(uuid).status, "TODO");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid updates the due date and preserves name and status", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const response = await put(server, uuid, {
      dueDate: "2027-01-15T10:00:00.000Z",
    });

    assert.equal(response.statusCode, 200, response.body);

    const body = JSON.parse(response.body);
    assert.equal(body.name, "Write tests");
    assert.equal(body.status, "TODO");
    assert.equal(body.dueDate, "2027-01-15T10:00:00.000Z");

    const stored = server.tasks.get(uuid);
    assert.equal(stored.status, "TODO");
    assert.ok(stored.dueDate instanceof Date);
    assert.equal(stored.dueDate.toISOString(), "2027-01-15T10:00:00.000Z");
    assert.equal(stored.name, "Write tests");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid updates both status and due date together", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const response = await put(server, uuid, {
      status: "DONE",
      dueDate: "2027-02-01T00:00:00.000Z",
    });

    assert.equal(response.statusCode, 200, response.body);

    const body = JSON.parse(response.body);
    assert.equal(body.status, "DONE");
    assert.equal(body.dueDate, "2027-02-01T00:00:00.000Z");
    assert.equal(body.name, "Write tests");

    const stored = server.tasks.get(uuid);
    assert.equal(stored.status, "DONE");
    assert.equal(stored.dueDate.toISOString(), "2027-02-01T00:00:00.000Z");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid is case-insensitive for the stored uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const upperUuid = uuid.toUpperCase();

    const response = await put(server, upperUuid, { status: "DONE" });

    assert.equal(response.statusCode, 200, response.body);
    assert.equal(JSON.parse(response.body).status, "DONE");
    assert.equal(server.tasks.get(uuid).status, "DONE");
    assert.equal(server.tasks.size, 1, "no duplicate task must be created");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 404 for an unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const unknownUuid = randomUUID();
    assert.notEqual(unknownUuid, uuid);

    const response = await put(server, unknownUuid, { status: "DONE" });

    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
    assert.equal(server.tasks.size, 1, "unknown lookup must not create a task");
    assert.equal(server.tasks.get(uuid).status, "TODO");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 404 for a well-formed but unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const response = await put(
      server,
      "11111111-2222-3333-4444-555555555555",
      { status: "DONE" },
    );
    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 400 for a malformed uuid", async () => {
  const server = await build({ logger: false });

  try {
    const cases = [
      "not-a-uuid",
      "123",
      "11111111-2222-3333-4444-55555555555",
      "g1111111-2222-3333-4444-555555555555",
    ];

    for (const uuid of cases) {
      const response = await put(server, uuid, { status: "DONE" });
      assert.equal(response.statusCode, 400, `uuid: ${uuid}`);
      assert.match(response.body, /must be a valid uuid|uuid/i);
    }
    assert.equal(server.tasks.size, 0, "malformed uuid must not create a task");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 400 for an invalid status", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const cases = [
      { status: "done" },
      { status: "TODO " },
      { status: "IN_PROGRESS" },
      { status: "" },
      { status: 42 },
    ];

    // Note: "TODO " is trimmed by the handler, so it would be valid in
    // the handler; only schema-level / enum cases are rejected here.
    // The other invalid values must be rejected.
    for (const payload of cases.slice(0, 4)) {
      const response = await put(server, uuid, payload);
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }

    const response = await put(server, uuid, { status: 42 });
    assert.equal(response.statusCode, 400);
    assert.equal(server.tasks.get(uuid).status, "TODO");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 400 for an invalid dueDate", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const cases = [
      { dueDate: "not-a-date" },
      { dueDate: "2026-13-01T00:00:00Z" },
      { dueDate: 12345 },
      { status: "DONE", dueDate: "not-a-date" },
    ];

    for (const payload of cases) {
      const response = await put(server, uuid, payload);
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }

    const stored = server.tasks.get(uuid);
    assert.equal(stored.status, "TODO");
    assert.equal(stored.dueDate.toISOString(), "2026-12-31T23:59:59.000Z");
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid returns 400 when neither status nor dueDate is provided", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const response = await put(server, uuid, {});

    assert.equal(response.statusCode, 400);
    assert.match(response.body, /at least one/i);
    assert.equal(server.tasks.get(uuid).status, "TODO");
    assert.equal(
      server.tasks.get(uuid).dueDate.toISOString(),
      "2026-12-31T23:59:59.000Z",
    );

    const emptyResponse = await put(server, uuid, undefined);
    // An empty / undefined payload is rejected as well (no field to update).
    assert.equal(emptyResponse.statusCode, 400);
  } finally {
    await server.close();
  }
});

test("PUT /tasks/:uuid rejects unknown extra properties", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);

    const response = await put(server, uuid, {
      status: "DONE",
      name: "Should not be updated",
    });

    assert.equal(response.statusCode, 400);
    assert.equal(server.tasks.get(uuid).name, "Write tests");
    assert.equal(server.tasks.get(uuid).status, "TODO");
  } finally {
    await server.close();
  }
});

test("errorHandler formats validation errors as 400 and other errors as 500", () => {
  const validationError = {
    message: "body/status must be equal to one of the enum values",
    validation: [
      {
        instancePath: "/status",
        message: "must be equal to one of the enum values",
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

test("handler updates the status of a stored task", () => {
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

  handler({ params: { uuid }, body: { status: "DONE" }, tasks }, reply);

  assert.equal(reply.sentValue.status, "DONE");
  assert.equal(reply.sentValue.dueDate, "2026-06-15T12:00:00.000Z");
  assert.equal(reply.sentValue.name, "Direct");
  assert.equal(tasks.get(uuid).status, "DONE");
  assert.ok(tasks.get(uuid).dueDate instanceof Date);
});

test("handler updates the dueDate of a stored task and preserves status", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Direct",
    dueDate: new Date("2026-06-15T12:00:00Z"),
    status: "DONE",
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

  handler(
    {
      params: { uuid },
      body: { dueDate: "2026-07-15T12:00:00Z" },
      tasks,
    },
    reply,
  );

  assert.equal(reply.sentValue.status, "DONE");
  assert.equal(reply.sentValue.dueDate, "2026-07-15T12:00:00.000Z");
  assert.equal(tasks.get(uuid).status, "DONE");
  assert.ok(tasks.get(uuid).dueDate instanceof Date);
  assert.equal(tasks.get(uuid).dueDate.toISOString(), "2026-07-15T12:00:00.000Z");
});

test("handler updates both status and dueDate", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Both",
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

  handler(
    {
      params: { uuid },
      body: { status: "DONE", dueDate: "2026-08-15T12:00:00Z" },
      tasks,
    },
    reply,
  );

  assert.equal(reply.sentValue.status, "DONE");
  assert.equal(reply.sentValue.dueDate, "2026-08-15T12:00:00.000Z");
  assert.equal(tasks.get(uuid).status, "DONE");
  assert.equal(tasks.get(uuid).dueDate.toISOString(), "2026-08-15T12:00:00.000Z");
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

  handler({ params: { uuid }, body: { status: "DONE" }, tasks }, reply);

  assert.equal(reply.statusCode, 404);
  assert.match(reply.sentValue.message, /not found/i);
});

test("handler rejects an invalid status with a 400", () => {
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

  handler({ params: { uuid }, body: { status: "IN_PROGRESS" }, tasks }, reply);

  assert.equal(reply.statusCode, 400);
  assert.match(reply.sentValue.message, /status/i);
  assert.equal(tasks.get(uuid).status, "TODO");
});

test("handler rejects an invalid dueDate with a 400", () => {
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

  handler({ params: { uuid }, body: { dueDate: "not-a-date" }, tasks }, reply);

  assert.equal(reply.statusCode, 400);
  assert.match(reply.sentValue.message, /dueDate/i);
  assert.equal(tasks.get(uuid).dueDate.toISOString(), "2026-06-15T12:00:00.000Z");
});

test("handler returns 400 when neither status nor dueDate is provided", () => {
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

  handler({ params: { uuid }, body: {}, tasks }, reply);

  assert.equal(reply.statusCode, 400);
  assert.match(reply.sentValue.message, /at least one/i);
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

  handler({ params: { uuid: "not-a-uuid" }, body: { status: "DONE" }, tasks }, reply);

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

  handler(
    {
      params: { uuid },
      body: { status: "DONE" },
      server: { tasks },
    },
    reply,
  );

  assert.equal(reply.sentValue.status, "DONE");
  assert.equal(reply.sentValue.name, "Server task");
  assert.equal(tasks.get(uuid).status, "DONE");
});

test("handler defaults a missing stored status to TODO", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Legacy",
    dueDate: new Date("2026-06-15T12:00:00Z"),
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

  handler({ params: { uuid }, body: { dueDate: "2026-07-15T12:00:00Z" }, tasks }, reply);

  assert.equal(reply.sentValue.status, "TODO");
  assert.equal(reply.sentValue.dueDate, "2026-07-15T12:00:00.000Z");
});
