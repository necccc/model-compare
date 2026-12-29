import assert from "node:assert/strict";
import { test } from "node:test";

import { build } from "../app.mjs";
import * as postTaskModule from "./postTask.mjs";
import { postTask, schema, errorHandler, handler } from "./postTask.mjs";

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

test("postTask module exports config, schema, errorhandler and handler", () => {
  assert.equal(postTaskModule.method, "POST");
  assert.equal(postTaskModule.url, "/tasks");
  assert.equal(postTaskModule.operationId, "postTask");
  assert.equal(postTaskModule.config.operationId, "postTask");
  assert.equal(typeof postTaskModule.schema.body, "object");
  assert.equal(postTaskModule.schema.body.type, "object");
  assert.equal(typeof postTaskModule.schema.body.properties.name, "object");
  assert.equal(postTaskModule.schema.body.properties.name.type, "string");
  assert.equal(postTaskModule.schema.body.properties.dueDate.type, "string");
  assert.equal(
    postTaskModule.schema.body.properties.dueDate.format,
    "date-time",
  );
  assert.deepEqual(postTaskModule.schema.body.required, [
    "name",
    "dueDate",
  ]);
  assert.equal(typeof postTaskModule.schema.body.properties.status, "object");
  assert.equal(
    postTaskModule.schema.body.properties.status.type,
    "string",
  );
  assert.deepEqual(postTaskModule.schema.body.properties.status.enum, [
    "DONE",
    "TODO",
  ]);
  assert.equal(typeof postTaskModule.errorHandler, "function");
  assert.equal(typeof postTaskModule.errorhandler, "function");
  assert.equal(typeof postTaskModule.handler, "function");
  assert.equal(typeof postTaskModule.routeHandler, "function");

  assert.equal(postTask.method, "POST");
  assert.equal(postTask.url, "/tasks");
  assert.equal(postTask.config.operationId, "postTask");
  assert.equal(postTask.schema, schema);
  assert.equal(postTask.errorHandler, errorHandler);
  assert.equal(postTask.errorhandler, errorHandler);
  assert.equal(postTask.handler, handler);
});

test("POST /tasks stores the task in the server map and returns a uuid as text", async () => {
  const server = await build({ logger: false });

  try {
    assert.ok(server.tasks instanceof Map);

    const response = await post(server, {
      name: "  Write tests  ",
      dueDate: "2026-12-31T23:59:59.000Z",
    });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers["content-type"], /text\/plain/);
    assert.match(response.body, uuidPattern);

    const stored = server.tasks.get(response.body);
    assert.ok(stored, "task must be stored under the returned uuid");
    assert.equal(stored.name, "Write tests");
    assert.ok(stored.dueDate instanceof Date);
    assert.equal(
      stored.dueDate.toISOString(),
      "2026-12-31T23:59:59.000Z",
    );
    assert.equal(stored.status, "TODO", "status defaults to TODO");
  } finally {
    await server.close();
  }
});

test("POST /tasks stores an explicit status and rejects an invalid status", async () => {
  const server = await build({ logger: false });

  try {
    const response = await post(server, {
      name: "Done task",
      dueDate: "2026-12-31T23:59:59.000Z",
      status: "DONE",
    });

    assert.equal(response.statusCode, 200);
    assert.equal(server.tasks.get(response.body).status, "DONE");

    const invalid = await post(server, {
      name: "Invalid status",
      dueDate: "2026-12-31T23:59:59.000Z",
      status: "IN_PROGRESS",
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(server.tasks.size, 1);
  } finally {
    await server.close();
  }
});

test("POST /tasks generates distinct uuids for separate calls", async () => {
  const server = await build({ logger: false });

  try {
    const first = await post(server, {
      name: "First task",
      dueDate: "2026-01-01T00:00:00Z",
    });
    const second = await post(server, {
      name: "Second task",
      dueDate: "2026-01-02T00:00:00Z",
    });

    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.notEqual(first.body, second.body);
    assert.ok(server.tasks.has(first.body));
    assert.ok(server.tasks.has(second.body));
  } finally {
    await server.close();
  }
});

test("POST /tasks rejects invalid input with a 400 response", async () => {
  const server = await build({ logger: false });

  try {
    const cases = [
      // missing dueDate
      { name: "No due date" },
      // empty / whitespace-only name
      { name: "   ", dueDate: "2026-01-01T00:00:00Z" },
      // invalid datetime
      { name: "Bad date", dueDate: "not-a-date" },
      // invalid month / day
      { name: "Bad date", dueDate: "2026-13-01T00:00:00Z" },
      // wrong types
      { name: 42, dueDate: "2026-01-01T00:00:00Z" },
      { name: "Task", dueDate: 12345 },
      // unknown extra property
      {
        name: "Task",
        dueDate: "2026-01-01T00:00:00Z",
        extra: "value",
      },
      // missing name
      { dueDate: "2026-01-01T00:00:00Z" },
    ];

    for (const payload of cases) {
      const response = await post(server, payload);
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }
    assert.equal(server.tasks.size, 0, "no invalid task must be stored");
  } finally {
    await server.close();
  }
});

test("POST /tasks rejects a whitespace-only name even after sanitation", async () => {
  const server = await build({ logger: false });

  try {
    const response = await post(server, {
      name: "   ",
      dueDate: "2026-01-01T00:00:00Z",
    });
    assert.equal(response.statusCode, 400);
    assert.match(response.body, /must not be empty|fewer than 1/i);
  } finally {
    await server.close();
  }
});

test("POST /tasks returns 400, not 200, for a malformed datetime", async () => {
  const server = await build({ logger: false });

  try {
    const response = await post(server, {
      name: "Task",
      dueDate: "2026-01-01T00:00:00Z ",
    });
    assert.equal(response.statusCode, 400);
    assert.equal(server.tasks.size, 0);
  } finally {
    await server.close();
  }
});

test("errorHandler formats validation errors as 400 and other errors as 500", () => {
  const validationError = {
    message: "body/name must NOT have fewer than 1 characters",
    validation: [
      {
        instancePath: "/name",
        message: "must NOT have fewer than 1 characters",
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

test("handler converts dueDate to a Date and stores it under a new uuid", async () => {
  const tasks = new Map();
  const reply = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    type() {
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler({ body: { name: " Direct ", dueDate: "2026-06-15T12:00:00Z" }, tasks }, reply);

  assert.match(reply.sentValue, uuidPattern);
  const stored = tasks.get(reply.sentValue);
  assert.equal(stored.name, "Direct");
  assert.ok(stored.dueDate instanceof Date);
  assert.equal(stored.dueDate.toISOString(), "2026-06-15T12:00:00.000Z");
});

test("handler uses request.server.tasks when available", async () => {
  const tasks = new Map();
  const reply = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    type() {
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler(
    {
      body: { name: "Server task", dueDate: "2026-06-15T12:00:00Z" },
      server: { tasks },
    },
    reply,
  );

  assert.match(reply.sentValue, uuidPattern);
  assert.equal(tasks.get(reply.sentValue).name, "Server task");
});

test("handler rejects an invalid dueDate that survives the schema check", async () => {
  const tasks = new Map();
  const reply = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    type() {
      return this;
    },
    send(value) {
      this.sentValue = value;
      return this;
    },
  };

  handler(
    {
      body: { name: "Task", dueDate: "not-a-date" },
      tasks,
    },
    reply,
  );

  assert.equal(reply.statusCode, 400);
  assert.equal(tasks.size, 0);
});
