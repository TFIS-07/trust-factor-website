import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "../src/index.js";

const originalFetch = globalThis.fetch;
const allowedOrigin = "https://tfis.example";
const env = {
  ALLOWED_ORIGIN: allowedOrigin,
  GAS_WEB_APP_URL: "https://script.google.com/macros/s/test-deployment/exec"
};
const validInquiry = {
  fullName: "Taylor Example",
  email: "taylor@example.com",
  phone: "+1 202 555 0100",
  service: "USA B1/B2 Visa Assistance",
  country: "United States",
  message: "I would like information about your service.",
  website: ""
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("answers allowed CORS preflight requests", async () => {
  const request = new Request("https://proxy.example/inquiry", {
    method: "OPTIONS",
    headers: { Origin: allowedOrigin }
  });

  const response = await worker.fetch(request, env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
});

test("rejects requests from an unapproved origin", async () => {
  const request = createPostRequest(validInquiry, { Origin: "https://attacker.example" });
  const response = await worker.fetch(request, env);

  assert.equal(response.status, 403);
  assert.equal((await response.json()).success, false);
});

test("rejects honeypot submissions without forwarding them", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return Response.json({ success: true });
  };
  const request = createPostRequest({ ...validInquiry, website: "bot-filled-this" });
  const response = await worker.fetch(request, env);

  assert.equal(response.status, 400);
  assert.equal(upstreamCalled, false);
});

test("rejects invalid required fields before forwarding", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return Response.json({ success: true });
  };
  const request = createPostRequest({ ...validInquiry, country: " " });
  const response = await worker.fetch(request, env);

  assert.equal(response.status, 400);
  assert.equal(upstreamCalled, false);
});

test("returns success only after Apps Script confirms email delivery", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, env.GAS_WEB_APP_URL);
    assert.equal(options.method, "POST");
    return Response.json({ success: true, submissionDateTime: "2026-12-19 10:00:00 UTC" });
  };
  const response = await worker.fetch(createPostRequest(validInquiry), env);

  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
});

test("does not report success when Apps Script reports delivery failure", async () => {
  globalThis.fetch = async () => Response.json({
    success: false,
    error: "The inquiry could not be delivered. Please try again."
  });
  const response = await worker.fetch(createPostRequest(validInquiry), env);

  assert.equal(response.status, 502);
  assert.equal((await response.json()).success, false);
});

function createPostRequest(body, extraHeaders = {}) {
  return new Request("https://proxy.example/inquiry", {
    method: "POST",
    headers: {
      Origin: allowedOrigin,
      "Content-Type": "application/json",
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
}
