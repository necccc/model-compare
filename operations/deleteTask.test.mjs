import assert from "node:assert";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, errorHandler, handler, removeTask, schema } from "./deleteTask.mjs";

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

function deleteTask(app, id, headers = {}, body = undefined) {
  return app.inject({
    method: "DELETE",
    url: `/tasks/${id}`,
    headers,
    body: body,
  });
}

function getTask(app, id) {
  return app.inject({ method: "GET", url: `/tasks/${id}` });
}

test("the route module is registered under the operation id deleteTask", async (t) => {
  const app = await build();
  t.after(() => app.close());

  assert.equal(typeof handler, "function");
  assert.equal(typeof errorHandler, "function");
  assert.equal(config.method, "DELETE");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(config.operationId, "deleteTask");
  assert.ok(schema.params.properties.id);

  assert.ok(app.hasRoute({ method: "DELETE", url: "/tasks/:id" }));
});

test("a stored task is deleted by its uuid and answered with 204", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "write the report", "2026-01-31T12:00:00.000Z");
  const response = await deleteTask(app, id);

  assert.equal(response.statusCode, 204);
  assert.equal(response.body, "");
  assert.equal(app.tasks.size, 0);
  assert.equal(app.tasks.get(id), undefined);
});

test("a deleted task is no longer readable", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "write the report", "2026-01-31T12:00:00.000Z");
  assert.equal((await deleteTask(app, id)).statusCode, 204);

  const response = await getTask(app, id);
  assert.equal(response.statusCode, 404);
  assert.equal(JSON.parse(response.body).error, "Not Found");
});

test("only the task addressed by the uuid is removed", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const first = await createTask(app, "first", "2026-03-01T00:00:00Z");
  const second = await createTask(app, "second", "2026-03-02T00:00:00Z");
  const third = await createTask(app, "third", "2026-03-03T00:00:00Z");

  const response = await deleteTask(app, second);
  assert.equal(response.statusCode, 204);

  assert.equal(app.tasks.size, 2);
  assert.ok(app.tasks.has(first));
  assert.ok(app.tasks.has(third));
  assert.equal((await getTask(app, first)).statusCode, 200);
  assert.equal((await getTask(app, third)).statusCode, 200);
  assert.equal((await getTask(app, second)).statusCode, 404);
});

test("a uuid written in upper case deletes the same task", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "round trip", "2026-06-15T09:30:00+02:00");
  const response = await deleteTask(app, id.toUpperCase());

  assert.equal(response.statusCode, 204);
  assert.equal(app.tasks.size, 0);
});

test("deleting a uuid the server has never seen is answered with 404", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await deleteTask(app, "11111111-1111-4111-8111-111111111111");

  assert.equal(response.statusCode, 404);

  const payload = JSON.parse(response.body);
  assert.equal(payload.error, "Not Found");
  assert.match(payload.message, /11111111-1111-4111-8111-111111111111/);
  assert.equal(app.tasks.size, 0);
});

test("deleting the same uuid twice is answered with 404 the second time", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "delete twice", "2026-04-01T00:00:00Z");

  assert.equal((await deleteTask(app, id)).statusCode, 204);
  assert.equal((await deleteTask(app, id)).statusCode, 404);
  assert.equal(app.tasks.size, 0);
});

test("a uuid that is not in uuid form is rejected before the store is read", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "existing", "2026-01-31T12:00:00Z");

  for (const invalid of ["not-a-uuid", "", id.slice(0, 30), "00000000-0000-4000-8000-00000000000"]) {
    const response = await deleteTask(app, invalid);
    assert.equal(response.statusCode, 400, `id ${JSON.stringify(invalid)} should be rejected`);
  }

  assert.equal(app.tasks.size, 1);
  assert.equal((await getTask(app, id)).statusCode, 200);
});

test("a request body is not needed and does not keep the task alive", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "body is ignored", "2026-01-31T12:00:00Z");
  const response = await deleteTask(
    app,
    id,
    { "content-type": "application/json" },
    JSON.stringify({ name: "should not matter" }),
  );

  assert.equal(response.statusCode, 204);
  assert.equal(app.tasks.size, 0);
});

test("the other task endpoints still work after a deletion", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "keep then delete", "2026-05-01T00:00:00Z");
  const replacement = await createTask(app, "replacement", "2026-05-02T00:00:00Z");

  assert.equal((await deleteTask(app, id)).statusCode, 204);

  const response = await app.inject({
    method: "PUT",
    url: `/tasks/${replacement}`,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "DONE" }),
  });

  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).status, "DONE");
  assert.equal(app.tasks.size, 1);
});

test("the route error handler answers rejected requests", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await deleteTask(app, "oops");
  const payload = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(payload.error, "Bad Request");
  assert.match(payload.message, /params\/id/);
  assert.ok(Array.isArray(payload.details));
  assert.ok(payload.details.some((detail) => detail.includes("id")));
});

test("removeTask deletes the lower case key and reports a missing task", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const tasks = new Map([[id, { name: "tidy up", dueDate: new Date("2026-02-01T10:00:00Z") }]]);

  assert.equal(removeTask(tasks, id.toUpperCase()), id);
  assert.equal(tasks.size, 0);

  assert.throws(() => removeTask(tasks, id), (error) => error.statusCode === 404 && error.name === "NotFoundError");
  assert.equal(tasks.size, 0);
});
