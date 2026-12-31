import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

/**
 * Offline check of POST /api/leads: a visitor gets a receipt only when a channel the team reads
 * accepted the lead. Every outside call is stubbed; an unexpected one fails the test. People and
 * keys here are invented.
 */
type Env = Record<string, string | undefined>;
const KEYS = ["NODE_ENV", "LEAD_LOCAL_INBOX", "RESEND_API_KEY", "LEAD_INBOX_EMAIL", "HUBSPOT_ACCESS_TOKEN", "TURNSTILE_SECRET_KEY", "HCAPTCHA_SECRET_KEY"];
const RESEND = { RESEND_API_KEY: "fake", LEAD_INBOX_EMAIL: "inbox@example.test" };
const HUBSPOT = { HUBSPOT_ACCESS_TOKEN: "fake" };

const person = {
  formType: "quote-request",
  audience: "homeowner",
  name: "Test Person",
  email: "test@example.test",
  configuratorState: { layout: "l-shape", plan: "Measured: back wall 10′ 0″, side wall 10′ 0″." },
};

async function main() {
  process.chdir(await fs.mkdtemp(path.join(os.tmpdir(), "leads-")));
  const { POST } = await import("../src/app/api/leads/route");
  const quiet = console.error;
  let sent: Array<{ url: string; body: string }> = [];

  async function post(env: Env, replies: Record<string, number | "timeout">, body: object = person, files: File[] = []) {
    for (const k of KEYS) delete (process.env as Env)[k];
    Object.assign(process.env, { NODE_ENV: "production" }, env);
    sent = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push({ url, body: String(init?.body) });
      const reply = Object.entries(replies).find(([host]) => url.includes(host))?.[1];
      assert.ok(reply !== undefined, `unexpected call to ${url}`);
      if (reply === "timeout") throw new DOMException("timed out", "TimeoutError");
      return new Response("{}", { status: reply });
    }) as typeof fetch;
    const fd = new FormData();
    fd.append("payload", JSON.stringify(body));
    files.forEach((f) => fd.append("files", f));
    console.error = () => {};
    const res = await POST(new NextRequest("http://localhost/api/leads", { method: "POST", body: fd }));
    console.error = quiet;
    return { status: res.status, data: (await res.json()) as Record<string, unknown> };
  }
  const refused = (r: { status: number; data: Record<string, unknown> }, status: number, label: string) => {
    assert.equal(r.status, status, label);
    assert.equal(r.data.ok, false, label);
    assert.equal(r.data.leadId, undefined, `${label}: no reference number`);
  };

  refused(await post({}, {}), 502, "no channel configured");
  refused(await post(RESEND, { "resend.com": 500 }), 502, "email rejected");
  refused(await post(RESEND, { "resend.com": "timeout" }), 502, "email timed out");
  refused(await post(HUBSPOT, { "hubapi.com": 409 }), 502, "CRM contact already existed, request not saved");
  refused(await post(RESEND, {}, { ...person, website_url: "autofilled" }), 400, "hidden field filled");
  refused(await post(RESEND, {}, { ...person, email: "nope" }), 400, "bad email");

  const mail = await post(RESEND, { "resend.com": 200 });
  assert.equal(mail.status, 201);
  assert.match(String(mail.data.leadId), /^LD-/);
  assert.match(sent[0].body, /quote-request/);
  assert.match(sent[0].body, /back wall 10′ 0″/);

  const mixed = await post({ ...RESEND, ...HUBSPOT }, { "resend.com": 200, "hubapi.com": 500 });
  assert.equal(mixed.status, 201, "one working channel is enough");

  const sketch = new File(["x"], "sketch.pdf", { type: "application/pdf" });
  const withFile = await post(RESEND, { "resend.com": 200 }, person, [sketch]);
  assert.equal(withFile.data.filesReceived, 0);
  assert.deepEqual(withFile.data.filesNotReceived, ["sketch.pdf"]);
  assert.match(sent[0].body, /Files NOT received[^\\]*sketch\.pdf/);

  const local = await post({ LEAD_LOCAL_INBOX: "1" }, {}, person, [sketch]);
  assert.equal(local.status, 201);
  assert.equal(local.data.filesReceived, 1);

  console.log("PASS: a receipt needs a real delivery; failures, timeouts, known contacts and unsaved files are reported");
}

void main();
