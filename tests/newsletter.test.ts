import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";
import { addSubscriber } from "../lib/brevo";
import { subscribeToNewsletter } from "../lib/newsletter";

const KEY = "test-key";
const LIST = 7;
interface Contact {
  listIds: number[];
  emailBlacklisted: boolean;
  listUnsubscribed?: number[];
}

/** A stand-in for the two Brevo calls the form makes. */
let server: Server;
let contacts: Map<string, Contact>;
let calls: string[];
let saveAnswer: { status: number; body?: unknown } | null;
let hideReads: number;
let forget: boolean;
const logged = mock.method(console, "error", () => {});

before(async () => {
  server = createServer(async (req, res) => {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    calls.push(`${req.method} ${req.url}`);
    if (req.headers["api-key"] !== KEY) return reply(401, { code: "unauthorized", message: "Key not found" });
    if (req.method === "POST" && req.url === "/v3/contacts") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw) as { email: string; listIds: number[]; updateEnabled: boolean };
      assert.deepEqual(Object.keys(body).sort(), ["email", "listIds", "updateEnabled"]);
      if (saveAnswer) return reply(saveAnswer.status, saveAnswer.body);
      const old = contacts.get(body.email);
      if (old && !body.updateEnabled) return reply(400, { code: "duplicate_parameter", message: "exists" });
      if (!forget) {
        contacts.set(body.email, {
          emailBlacklisted: false,
          ...old,
          listIds: [...new Set([...(old?.listIds ?? []), ...body.listIds])],
        });
      }
      return old ? reply(204) : reply(201, { id: 1 });
    }
    const url = new URL(req.url!, "http://x");
    const contact = contacts.get(decodeURIComponent(url.pathname.replace("/v3/contacts/", "")));
    if (!contact || hideReads-- > 0) return reply(404, { code: "document_not_found", message: "no contact" });
    reply(200, contact);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.BREVO_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => {
  process.env.BREVO_API_KEY = KEY;
  process.env.BREVO_LIST_ID = String(LIST);
  contacts = new Map();
  calls = [];
  saveAnswer = null;
  hideReads = 0;
  forget = false;
  logged.mock.resetCalls();
});

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

test("a signup is saved to the list, read back, then reported", async () => {
  assert.equal(await addSubscriber("  Reader+books@Example.com "), "saved");
  assert.deepEqual(contacts.get("reader+books@example.com")?.listIds, [LIST]);
  assert.deepEqual(calls, [
    "POST /v3/contacts",
    "GET /v3/contacts/reader%2Bbooks%40example.com?identifierType=email_id",
  ]);
});

test("signing up twice, or from another list, keeps one contact", async () => {
  contacts.set("reader@example.com", { listIds: [2], emailBlacklisted: false });
  assert.equal(await addSubscriber("reader@example.com"), "saved");
  assert.equal(await addSubscriber("reader@example.com"), "saved");
  assert.equal(contacts.size, 1);
  assert.deepEqual(contacts.get("reader@example.com")?.listIds, [2, LIST]);
});

test("someone who unsubscribed stays unsubscribed and isn't told they're on the list", async () => {
  contacts.set("left@example.com", { listIds: [], emailBlacklisted: true });
  contacts.set("left-list@example.com", { listIds: [], emailBlacklisted: false, listUnsubscribed: [LIST] });
  assert.equal(await addSubscriber("left@example.com"), "blocked");
  assert.equal(await addSubscriber("left-list@example.com"), "blocked");
  assert.equal(contacts.get("left@example.com")?.emailBlacklisted, true);
});

test("a contact that takes a moment to appear is still confirmed", async () => {
  hideReads = 1;
  assert.equal(await addSubscriber("slow@example.com"), "saved");
});

test("an accepted signup that never appears isn't called saved", async () => {
  forget = true;
  assert.equal(await addSubscriber("lost@example.com"), "failed");
});

test("Brevo errors are failures, and logs hold no address or key", async () => {
  for (const status of [400, 401, 429, 500]) {
    saveAnswer = { status, body: { code: "invalid_parameter", message: "secret@example.com is not valid" } };
    assert.equal(await addSubscriber("secret@example.com"), "failed");
  }
  saveAnswer = null;
  process.env.BREVO_API_KEY = "wrong-key";
  assert.equal(await addSubscriber("secret@example.com"), "failed");
  const lines = logged.mock.calls.map((call) => call.arguments.join(" "));
  assert.equal(lines.length, 5);
  for (const line of lines) assert.doesNotMatch(line, /secret@|wrong-key|test-key/);
});

test("an unreachable Brevo is a failure", async () => {
  const base = process.env.BREVO_API_BASE;
  process.env.BREVO_API_BASE = "http://127.0.0.1:1";
  assert.equal(await addSubscriber("reader@example.com"), "failed");
  process.env.BREVO_API_BASE = base;
});

test("bad addresses and missing settings never reach Brevo", async () => {
  for (const bad of ["", "reader", "a@b", "a b@example.com", `${"a".repeat(250)}@example.com`, null, 5, {}]) {
    assert.equal(await addSubscriber(bad), "invalid-email");
  }
  for (const id of ["", "abc", "0", "-3", "1.5"]) {
    process.env.BREVO_LIST_ID = id;
    assert.equal(await addSubscriber("reader@example.com"), "not-configured");
  }
  process.env.BREVO_LIST_ID = String(LIST);
  delete process.env.BREVO_API_KEY;
  assert.equal(await addSubscriber("reader@example.com"), "not-configured");
  assert.deepEqual(calls, []);
});

test("the form keeps what was typed and drops bots without calling it saved", async () => {
  assert.deepEqual(await subscribeToNewsletter(null, form({ email: "reader@" })), {
    status: "invalid-email",
    email: "reader@",
  });
  const bot = await subscribeToNewsletter(null, form({ email: "bot@example.com", leave_blank: "x" }));
  assert.equal(bot.status, "failed");
  assert.deepEqual(calls, []);
  assert.equal((await subscribeToNewsletter(null, form({ email: "reader@example.com" }))).status, "saved");
});
