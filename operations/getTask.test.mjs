import assert from "node:assert";
import { test } from "node:test";
import { build } from "../app.mjs";
import { config, errorHandler, handler, schema, toTaskDto } from "./getTask.mjs";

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

function getTask(app, id) {
  return app.inject({ method: "GET", url: `/tasks/${id}` });
}

test("the route module is registered under the operation id getTask", async (t) => {
  const app = await build();
  t.after(() => app.close());

  assert.equal(typeof handler, "function");
  assert.equal(typeof errorHandler, "function");
  assert.equal(config.method, "GET");
  assert.equal(config.url, "/tasks/:id");
  assert.equal(config.operationId, "getTask");
  assert.ok(schema.params.properties.id);

  assert.ok(app.hasRoute({ method: "GET", url: "/tasks/:id" }));
});

test("a stored task is returned by its uuid", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "  write the report   ", "2026-01-31T12:00:00.000Z");
  const response = await getTask(app, id);

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /^application\/json/);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "write the report",
    dueDate: "2026-01-31T12:00:00.000Z",
    status: "TODO",
  });
});

test("each uuid returns only its own task", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const first = await createTask(app, "first", "2026-03-01T00:00:00Z");
  const second = await createTask(app, "second", "2026-03-02T00:00:00Z");

  const firstTask = JSON.parse((await getTask(app, first)).body);
  const secondTask = JSON.parse((await getTask(app, second)).body);

  assert.deepStrictEqual(firstTask, { id: first, name: "first", dueDate: "2026-03-01T00:00:00.000Z", status: "TODO" });
  assert.deepStrictEqual(secondTask, { id: second, name: "second", dueDate: "2026-03-02T00:00:00.000Z", status: "TODO" });
});

test("a uuid the server has never seen is answered with 404", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await getTask(app, "11111111-1111-4111-8111-111111111111");

  assert.equal(response.statusCode, 404);

  const payload = JSON.parse(response.body);
  assert.equal(payload.error, "Not Found");
  assert.match(payload.message, /11111111-1111-4111-8111-111111111111/);
});

test("a task missing from the store is answered with 404", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "delete me", "2026-04-01T00:00:00Z");
  app.tasks.delete(id);

  const response = await getTask(app, id);
  assert.equal(response.statusCode, 404);
});

test("a uuid that is not in uuid form is rejected before the store is read", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "existing", "2026-01-31T12:00:00Z");

  for (const invalid of ["not-a-uuid", "", id.slice(0, 30), "00000000-0000-4000-8000-00000000000"]) {
    const response = await getTask(app, invalid);
    assert.equal(response.statusCode, 400, `id ${JSON.stringify(invalid)} should be rejected`);
  }

  // The rejected lookups did not disturb the stored task.
  assert.equal((await getTask(app, id)).statusCode, 200);
});

test("a task is read as often as needed without changing it", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "read twice", "2026-05-01T00:00:00Z");
  const first = await getTask(app, id);
  const second = await getTask(app, id);

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(first.body, second.body);
  assert.equal(app.tasks.size, 1);
});

test("the route error handler answers rejected requests", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const response = await getTask(app, "oops");
  const payload = JSON.parse(response.body);

  assert.equal(response.statusCode, 400);
  assert.equal(payload.error, "Bad Request");
  assert.match(payload.message, /params\/id/);
});

test("toTaskDto serialises the stored due date as an ISO string", () => {
  const dto = toTaskDto("11111111-1111-4111-8111-111111111111", {
    name: "tidy up",
    dueDate: new Date("2026-02-01T10:00:00+02:00"),
    status: "DONE",
  });

  assert.deepStrictEqual(dto, {
    id: "11111111-1111-4111-8111-111111111111",
    name: "tidy up",
    dueDate: "2026-02-01T08:00:00.000Z",
    status: "DONE",
  });
});

test("toTaskDto reports TODO for a task stored without a status", () => {
  const dto = toTaskDto("11111111-1111-4111-8111-111111111111", {
    name: "legacy task",
    dueDate: new Date("2026-02-01T10:00:00+02:00"),
  });

  assert.equal(dto.status, "TODO");
});

test("creating and reading a task round-trips through the store", async (t) => {
  const app = await build();
  t.after(() => app.close());

  const id = await createTask(app, "round trip", "2026-06-15T09:30:00+02:00");
  assert.match(id, UUID_RE);

  const response = await getTask(app, id.toUpperCase());
  assert.equal(response.statusCode, 200);
  assert.deepStrictEqual(JSON.parse(response.body), {
    id,
    name: "round trip",
    dueDate: "2026-06-15T07:30:00.000Z",
    status: "TODO",
  });
});
