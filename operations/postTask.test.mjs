import assert from "node:assert";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, errorHandler, handler, sanitizeTask, schema } from "./postTask.mjs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function postTask (app, body, headers = { "content-type": "application/json" }) {
  return app.inject({
    method: "POST",
    url: "/tasks",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("the route module is registered under the operation id postTask", async (t) => {
  const app = await build();
  t.after(() => app.close());

  assert.equal(typeof handler, "function");
  assert.equal(typeof errorHandler, "function");
  assert.equal(config.method, "POST");
  assert.equal(config.url, "/tasks");
  assert.equal(config.operationId, "postTask");
  assert.ok(schema.body.properties.name);
  assert.ok(schema.body.properties.dueDate);

  assert.ok(app.hasRoute({ method: "POST", url: "/tasks" }));
});

test("the task store is registered on the server and reachable through the request", async (t) => {
  const app = await build();
  t.after(() => app.close());

  assert.ok(app.tasks instanceof Map);

  app.get("/store-inspection", (request, reply) => {
    reply.send({ registered: request.server.tasks instanceof Map, size: request.server.tasks.size });
  });

  const response = await app.inject({ method: "GET", url: "/store-inspection" });
  assert.deepStrictEqual(JSON.parse(response.body), { registered: true, size: 0 });
});

test("a valid task is sanitised, stored and its uuid is returned as text", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, {
    name: "  write the report   ",
    dueDate: "2026-01-31T12:00:00.000Z",
  });

  assert.equal(response.statusCode, 201);
  assert.match(response.headers["content-type"], /^text\/plain/);

  const id = response.body;
  assert.match(id, UUID_RE);

  const task = app.tasks.get(id);
  assert.ok(task);
  assert.equal(task.name, "write the report");
  assert.ok(task.dueDate instanceof Date);
  assert.deepStrictEqual(task, {
    name: "write the report",
    dueDate: new Date("2026-01-31T12:00:00.000Z"),
    status: "TODO",
  });
});

test("a task can be created with an explicit status", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "already done", dueDate: "2026-01-31T12:00:00.000Z", status: "DONE" });
  assert.equal(response.statusCode, 201);
  assert.equal(app.tasks.get(response.body).status, "DONE");
});

test("a status outside DONE and TODO is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "bad status", dueDate: "2026-01-31T12:00:00.000Z", status: "WIP" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("the due date keeps its offset when converted to a Date", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "call the bank", dueDate: "2026-02-01T10:00:00+02:00" });
  assert.equal(response.statusCode, 201);

  const task = app.tasks.get(response.body);
  assert.equal(task.dueDate.toISOString(), "2026-02-01T08:00:00.000Z");
});

test("every call returns a distinct uuid and stores its own task", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const first = await postTask(app, { name: "first", dueDate: "2026-03-01T00:00:00Z" });
  const second = await postTask(app, { name: "second", dueDate: "2026-03-02T00:00:00Z" });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.notEqual(first.body, second.body);
  assert.equal(app.tasks.size, 2);
  assert.equal(app.tasks.get(first.body).name, "first");
  assert.equal(app.tasks.get(second.body).name, "second");
});

test("a missing name is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { dueDate: "2026-01-31T12:00:00Z" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("a missing due date is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "no due date" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("a non-string name is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: 42, dueDate: "2026-01-31T12:00:00Z" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("a name that is only whitespace is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "   ", dueDate: "2026-01-31T12:00:00Z" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("an over-long name is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "a".repeat(201), dueDate: "2026-01-31T12:00:00Z" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("a name with control characters is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "evil\n\u0000task", dueDate: "2026-01-31T12:00:00Z" });
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("unknown body properties are stripped before storing the task", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "ok", dueDate: "2026-01-31T12:00:00Z", priority: "high" });
  assert.equal(response.statusCode, 201);

  const task = app.tasks.get(response.body);
  assert.deepStrictEqual(Object.keys(task), ["name", "dueDate", "status"]);
  assert.equal(task.priority, undefined);
});

test("an invalid due date is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  for (const dueDate of ["tomorrow", "12:00:00", "2026-13-01T00:00:00Z", 1767225600000]) {
    const response = await postTask(app, { name: "bad date", dueDate });
    assert.equal(response.statusCode, 400, `dueDate ${JSON.stringify(dueDate)} should be rejected`);
  }
  assert.equal(app.tasks.size, 0);
});

test("a malformed json body is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, "{\"name\": ");
  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.size, 0);
});

test("sanitizeTask trims the name, defaults the status and converts the due date to a Date", () => {
  const task = sanitizeTask({ name: "  tidy up  ", dueDate: "2026-01-31T12:00:00Z" });
  assert.deepStrictEqual(task, {
    name: "tidy up",
    dueDate: new Date("2026-01-31T12:00:00Z"),
    status: "TODO",
  });
});

test("rejected requests are answered by the route error handler", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await postTask(app, { name: "ok" });
  const payload = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(payload.error, "Bad Request");
  assert.match(payload.message, /dueDate/);
});
