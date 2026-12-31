import assert from "node:assert";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, errorHandler, handler, sanitizeUpdate, schema, TASK_STATUSES } from "./putTask.mjs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function createTask(app, name, dueDate) {
  const response = await app.inject({
    method: "POST",
    url: "/tasks",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, dueDate }),
  });

  assert.equal(response.statusCode, 201, `creating task ${JSON.stringify(name)} failed`);
  return response.body;
}

async function putTask(app, id, body, headers = { "content-type": "application/json" }) {
  return app.inject({
    method: "PUT",
    url: `/tasks/${id}`,
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function getTask(app, id) {
  return app.inject({ method: "GET", url: `/tasks/${id}` });
}

test("the route module is registered under the operation id putTask", async (t) => {
  const app = await build();
  t.after(() => app.close());

  assert.equal(typeof handler, "function");
  assert.equal(typeof errorHandler, "function");
  assert.equal(config.method, "PUT");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(config.operationId, "putTask");
  assert.ok(schema.params.properties.id);
  assert.ok(schema.body.properties.status);
  assert.ok(schema.body.properties.dueDate);
  assert.deepStrictEqual(TASK_STATUSES, ["DONE", "TODO"]);

  assert.ok(app.hasRoute({ method: "PUT", url: "/tasks/:id" }));
});

test("a stored task starts with status TODO", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "write the report", "2026-01-31T12:00:00.000Z");
  assert.deepStrictEqual(app.tasks.get(id), {
    name: "write the report",
    dueDate: new Date("2026-01-31T12:00:00.000Z"),
    status: "TODO",
  });
});

test("the status of a task is updated and the updated task is returned", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "write the report", "2026-01-31T12:00:00.000Z");
  const response = await putTask(app, id, { status: "DONE" });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /^application\/json/);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "write the report",
    dueDate: "2026-01-31T12:00:00.000Z",
    status: "DONE",
  });

  assert.equal(app.tasks.get(id).status, "DONE");
  assert.equal(app.tasks.get(id).dueDate.toISOString(), "2026-01-31T12:00:00.000Z");
  assert.equal(app.tasks.size, 1);
});

test("a task can be marked TODO again after it was DONE", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "revise the report", "2026-01-31T12:00:00.000Z");

  assert.equal((await putTask(app, id, { status: "DONE" })).statusCode, 200);
  assert.equal((await putTask(app, id, { status: "TODO" })).statusCode, 200);

  assert.equal(app.tasks.get(id).status, "TODO");
});

test("the due date is updated on its own and the other fields are kept", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "call the bank", "2026-01-31T12:00:00.000Z");
  await putTask(app, id, { status: "DONE" });

  const response = await putTask(app, id, { dueDate: "2026-02-10T09:00:00.000Z" });
  assert.equal(response.statusCode, 200);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "call the bank",
    dueDate: "2026-02-10T09:00:00.000Z",
    status: "DONE",
  });

  const task = app.tasks.get(id);
  assert.ok(task.dueDate instanceof Date);
  assert.deepStrictEqual(task, {
    name: "call the bank",
    dueDate: new Date("2026-02-10T09:00:00.000Z"),
    status: "DONE",
  });
});

test("status and due date can be updated in a single call", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "prepare the demo", "2026-01-31T12:00:00.000Z");
  const response = await putTask(app, id, { status: "DONE", dueDate: "2026-03-01T08:30:00+01:00" });

  assert.equal(response.statusCode, 200);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "prepare the demo",
    dueDate: "2026-03-01T07:30:00.000Z",
    status: "DONE",
  });
});

test("the due date keeps its offset when converted to a Date", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "call the bank", "2026-01-31T12:00:00.000Z");
  await putTask(app, id, { dueDate: "2026-02-01T10:00:00+02:00" });

  assert.equal(app.tasks.get(id).dueDate.toISOString(), "2026-02-01T08:00:00.000Z");
});

test("a uuid written in upper case updates the same task", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "round trip", "2026-06-15T09:30:00+02:00");
  const response = await putTask(app, id.toUpperCase(), { status: "DONE" });

  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).id, id);
  assert.equal(app.tasks.get(id).status, "DONE");
});

test("only the task addressed by the uuid is changed", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const first = await createTask(app, "first", "2026-03-01T00:00:00Z");
  const second = await createTask(app, "second", "2026-03-02T00:00:00Z");

  await putTask(app, first, { status: "DONE" });

  assert.equal(app.tasks.get(first).status, "DONE");
  assert.equal(app.tasks.get(second).status, "TODO");
  assert.equal(app.tasks.get(second).dueDate.toISOString(), "2026-03-02T00:00:00.000Z");
  assert.equal(app.tasks.size, 2);
});

test("updating a uuid the server has never seen is answered with 404", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await putTask(app, "11111111-1111-4111-8111-111111111111", { status: "DONE" });

  assert.equal(response.statusCode, 404);

  const payload = JSON.parse(response.body);
  assert.equal(payload.error, "Not Found");
  assert.match(payload.message, /11111111-1111-4111-8111-111111111111/);
  assert.equal(app.tasks.size, 0);
});

test("updating a task removed from the store is answered with 404", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "delete me", "2026-04-01T00:00:00Z");
  app.tasks.delete(id);

  const response = await putTask(app, id, { status: "DONE" });
  assert.equal(response.statusCode, 404);
  assert.equal(app.tasks.size, 0);
});

test("a uuid that is not in uuid form is rejected before the store is read", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "existing", "2026-01-31T12:00:00Z");

  for (const invalid of ["not-a-uuid", "", id.slice(0, 30), "00000000-0000-4000-8000-00000000000"]) {
    const response = await putTask(app, invalid, { status: "DONE" });
    assert.equal(response.statusCode, 400, `id ${JSON.stringify(invalid)} should be rejected`);
  }

  assert.equal(app.tasks.get(id).status, "TODO");
  assert.equal((await getTask(app, id)).statusCode, 200);
});

test("a body without status or due date is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "no changes", "2026-01-31T12:00:00Z");

  for (const body of [{}, { status: undefined }, "not-json-object"]) {
    const response = body === "not-json-object" ? await app.inject({ method: "PUT", url: `/tasks/${id}` }) : await putTask(app, id, body);
    assert.equal(response.statusCode, 400, `body ${JSON.stringify(body)} should be rejected`);
  }

  assert.deepStrictEqual(app.tasks.get(id), {
    name: "no changes",
    dueDate: new Date("2026-01-31T12:00:00.000Z"),
    status: "TODO",
  });
});

test("a status outside DONE and TODO is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "bad status", "2026-01-31T12:00:00Z");

  for (const status of ["done", "WIP", "", "DONE ", true, 1, null]) {
    const response = await putTask(app, id, { status });
    assert.equal(response.statusCode, 400, `status ${JSON.stringify(status)} should be rejected`);
  }

  assert.equal(app.tasks.get(id).status, "TODO");
});

test("an invalid due date is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "bad date", "2026-01-31T12:00:00Z");

  for (const dueDate of ["tomorrow", "12:00:00", "2026-13-01T00:00:00Z", 1767225600000]) {
    const response = await putTask(app, id, { dueDate });
    assert.equal(response.statusCode, 400, `dueDate ${JSON.stringify(dueDate)} should be rejected`);
  }

  assert.equal(app.tasks.get(id).dueDate.toISOString(), "2026-01-31T12:00:00.000Z");
  assert.equal(app.tasks.get(id).status, "TODO");
});

test("a property that is not updatable is stripped and the name is kept", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "keep the name", "2026-01-31T12:00:00Z");
  const response = await putTask(app, id, { status: "DONE", name: "renamed", priority: "high" });

  assert.equal(response.statusCode, 200);
  assert.deepStrictEqual(app.tasks.get(id), {
    name: "keep the name",
    dueDate: new Date("2026-01-31T12:00:00.000Z"),
    status: "DONE",
  });
});

test("a malformed json body is rejected", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "malformed", "2026-01-31T12:00:00Z");
  const response = await putTask(app, id, "{\"status\": ");

  assert.equal(response.statusCode, 400);
  assert.equal(app.tasks.get(id).status, "TODO");
});

test("updating a task twice is idempotent", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "twice", "2026-01-31T12:00:00Z");
  const first = await putTask(app, id, { status: "DONE" });
  const second = await putTask(app, id, { status: "DONE" });

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(first.body, second.body);
  assert.equal(app.tasks.size, 1);
});

test("the update is visible through getTask afterwards", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "read after update", "2026-01-31T12:00:00Z");
  await putTask(app, id, { status: "DONE", dueDate: "2026-07-01T00:00:00Z" });

  const response = await getTask(app, id);
  assert.equal(response.statusCode, 200);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "read after update",
    dueDate: "2026-07-01T00:00:00.000Z",
    status: "DONE",
  });
});

test("sanitizeUpdate keeps only the sent fields and converts the due date to a Date", () => {
  assert.deepStrictEqual(sanitizeUpdate({ status: "DONE" }), { status: "DONE" });
  assert.deepStrictEqual(sanitizeUpdate({ dueDate: "2026-02-01T10:00:00+02:00" }), {
    dueDate: new Date("2026-02-01T10:00:00+02:00"),
  });
  assert.deepStrictEqual(sanitizeUpdate({ status: "TODO", dueDate: "2026-02-01T10:00:00+02:00" }), {
    status: "TODO",
    dueDate: new Date("2026-02-01T10:00:00+02:00"),
  });
  assert.deepStrictEqual(sanitizeUpdate({ dueDate: "2026-02-01T10:00:00Z" }), {
    dueDate: new Date("2026-02-01T10:00:00Z"),
  });
});

test("sanitizeUpdate rejects a body with nothing to update", () => {
  assert.throws(() => sanitizeUpdate({}), /status or dueDate/);
  assert.throws(() => sanitizeUpdate({ dueDate: "tomorrow" }), /dueDate/);
});

test("rejected requests are answered by the route error handler", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "error handler", "2026-01-31T12:00:00Z");
  const response = await putTask(app, id, { status: "WIP" });
  const payload = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(payload.error, "Bad Request");
  assert.match(payload.message, /status/);
  assert.ok(Array.isArray(payload.details));
  assert.ok(payload.details.some((detail) => detail.includes("status")));
});
