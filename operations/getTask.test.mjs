import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { build } from "../app.mjs";
import * as getTaskModule from "./getTask.mjs";
import { getTask, schema, errorHandler, handler } from "./getTask.mjs";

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

test("getTask module exports config, schema, errorhandler and handler", () => {
  assert.equal(getTaskModule.method, "GET");
  assert.equal(getTaskModule.url, "/tasks/:uuid");
  assert.equal(getTaskModule.operationId, "getTask");
  assert.equal(getTaskModule.config.operationId, "getTask");
  assert.equal(typeof getTaskModule.schema.params, "object");
  assert.equal(getTaskModule.schema.params.type, "object");
  assert.equal(
    typeof getTaskModule.schema.params.properties.uuid,
    "object",
  );
  assert.equal(getTaskModule.schema.params.properties.uuid.type, "string");
  assert.equal(
    getTaskModule.schema.params.properties.uuid.format,
    "uuid",
  );
  assert.deepEqual(getTaskModule.schema.params.required, ["uuid"]);
  assert.equal(
    typeof getTaskModule.schema.response[200].properties.name,
    "object",
  );
  assert.equal(
    getTaskModule.schema.response[200].properties.name.type,
    "string",
  );
  assert.equal(
    getTaskModule.schema.response[200].properties.dueDate.type,
    "string",
  );
  assert.equal(
    getTaskModule.schema.response[200].properties.dueDate.format,
    "date-time",
  );
  assert.equal(
    typeof getTaskModule.schema.response[200].properties.status,
    "object",
  );
  assert.deepEqual(
    getTaskModule.schema.response[200].properties.status.enum,
    ["DONE", "TODO"],
  );
  assert.deepEqual(getTaskModule.schema.response[200].required, [
    "name",
    "dueDate",
    "status",
  ]);
  assert.equal(typeof getTaskModule.errorHandler, "function");
  assert.equal(typeof getTaskModule.errorhandler, "function");
  assert.equal(typeof getTaskModule.handler, "function");
  assert.equal(typeof getTaskModule.routeHandler, "function");

  assert.equal(getTask.method, "GET");
  assert.equal(getTask.url, "/tasks/:uuid");
  assert.equal(getTask.config.operationId, "getTask");
  assert.equal(getTask.schema, schema);
  assert.equal(getTask.errorHandler, errorHandler);
  assert.equal(getTask.errorhandler, errorHandler);
  assert.equal(getTask.handler, handler);
});

test("GET /tasks/:uuid returns the task created via POST /tasks", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server, {
      name: "  Write tests  ",
      dueDate: "2026-12-31T23:59:59.000Z",
    });

    const response = await get(server, uuid);

    assert.equal(response.statusCode, 200);
    assert.match(response.headers["content-type"], /application\/json/);

    const body = JSON.parse(response.body);
    assert.equal(body.name, "Write tests");
    assert.equal(body.dueDate, "2026-12-31T23:59:59.000Z");
    assert.equal(body.status, "TODO");

    // The lookup must not mutate the store.
    assert.equal(server.tasks.size, 1);
    assert.ok(server.tasks.has(uuid));
  } finally {
    await server.close();
  }
});

test("GET /tasks/:uuid returns 404 for an unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const unknownUuid = randomUUID();
    assert.notEqual(unknownUuid, uuid);

    const response = await get(server, unknownUuid);

    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
    assert.equal(server.tasks.size, 1, "unknown lookup must not create a task");
  } finally {
    await server.close();
  }
});

test("GET /tasks/:uuid returns 404 for a well-formed but unknown uuid", async () => {
  const server = await build({ logger: false });

  try {
    const response = await get(
      server,
      "11111111-2222-3333-4444-555555555555",
    );
    assert.equal(response.statusCode, 404);
    assert.match(response.body, /not found/i);
  } finally {
    await server.close();
  }
});

test("GET /tasks/:uuid returns 400 for a malformed uuid", async () => {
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
      const response = await get(server, uuid);
      assert.equal(response.statusCode, 400, `uuid: ${uuid}`);
      assert.match(response.body, /must be a valid uuid|uuid/i);
    }
    assert.equal(server.tasks.size, 0, "malformed uuid must not create a task");
  } finally {
    await server.close();
  }
});

test("GET /tasks/:uuid is case-insensitive for the stored uuid", async () => {
  const server = await build({ logger: false });

  try {
    const uuid = await createTask(server);
    const upperUuid = uuid.toUpperCase();

    const response = await get(server, upperUuid);

    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).name, "Write tests");
    assert.equal(JSON.parse(response.body).dueDate, "2026-12-31T23:59:59.000Z");
  } finally {
    await server.close();
  }
});

test("GET /tasks/:uuid returns 400 for a missing uuid segment", async () => {
  const server = await build({ logger: false });

  try {
    const response = await server.inject({
      method: "GET",
      url: "/tasks/",
    });

    assert.equal(response.statusCode, 400);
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

test("handler returns the stored task for a known uuid", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "Direct",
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

  handler({ params: { uuid }, tasks }, reply);

  assert.equal(reply.sentValue.name, "Direct");
  assert.equal(reply.sentValue.dueDate, "2026-06-15T12:00:00.000Z");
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

  assert.equal(reply.sentValue.name, "Server task");
  assert.equal(reply.sentValue.dueDate, "2026-06-15T12:00:00.000Z");
});

test("handler handles a stored task whose dueDate is already a string", () => {
  const tasks = new Map();
  const uuid = randomUUID();
  tasks.set(uuid, {
    name: "String date",
    dueDate: "2026-06-15T12:00:00.000Z",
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

  assert.equal(reply.sentValue.name, "String date");
  assert.equal(reply.sentValue.dueDate, "2026-06-15T12:00:00.000Z");
});
