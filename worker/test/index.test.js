import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "../src/index.js";

const originalFetch = globalThis.fetch;
const allowedOrigin = "https://tfis.example";
const env = {
  ALLOWED_ORIGIN: allowedOrigin,
  GOOGLE_MAPS_API_KEY: "test-google-maps-key",
  GAS_WEB_APP_URL: "https://script.google.com/macros/s/test-deployment/exec"
};
const validInquiry = {
  fullName: "Taylor Example",
  email: "taylor@example.com",
  phone: "+1 202 555 0100",
  service: "USA B1/B2 Visa Assistance",
  location: "United States",
  placeId: "ChIJtestPlaceId",
  locationCountry: "United States",
  locationCity: "Omaha",
  locationState: "Nebraska",
  locationPostalCode: "68137",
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
  const request = createPostRequest({ ...validInquiry, location: " " });
  const response = await worker.fetch(request, env);

  assert.equal(response.status, 400);
  assert.equal(upstreamCalled, false);
});

test("returns Places Autocomplete suggestions using the server-side API key", async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://places.googleapis.com/v1/places:autocomplete");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-Goog-Api-Key"], env.GOOGLE_MAPS_API_KEY);
    assert.deepEqual(JSON.parse(options.body), {
      input: "Sing",
      sessionToken: "test-session-token",
      includeQueryPredictions: false
    });
    return Response.json({
      suggestions: [{
        placePrediction: {
          placeId: "ChIJsingapore",
          structuredFormat: {
            mainText: { text: "Singapore" },
            secondaryText: { text: "Singapore" }
          }
        }
      }]
    });
  };
  const response = await worker.fetch(createPostRequest(
    { input: "Sing", sessionToken: "test-session-token" },
    {},
    "/places/autocomplete"
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).suggestions, [{
    placeId: "ChIJsingapore",
    primaryText: "Singapore",
    secondaryText: "Singapore"
  }]);
});

test("returns selected place details and only requested address fields", async () => {
  globalThis.fetch = async (url, options) => {
    const requestUrl = new URL(url);
    assert.equal(requestUrl.pathname, "/v1/places/ChIJsingapore");
    assert.equal(requestUrl.searchParams.get("sessionToken"), "test-session-token");
    assert.equal(options.headers["X-Goog-Api-Key"], env.GOOGLE_MAPS_API_KEY);
    assert.equal(options.headers["X-Goog-FieldMask"], "id,formattedAddress,addressComponents");
    return Response.json({
      id: "ChIJsingapore",
      formattedAddress: "Singapore",
      addressComponents: [
        { longText: "Singapore", types: ["country"] },
        { longText: "Singapore", types: ["locality"] },
        { longText: "Central Singapore", types: ["administrative_area_level_1"] },
        { longText: "018956", types: ["postal_code"] }
      ]
    });
  };
  const response = await worker.fetch(createPostRequest(
    { placeId: "ChIJsingapore", sessionToken: "test-session-token" },
    {},
    "/places/details"
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    placeId: "ChIJsingapore",
    formattedAddress: "Singapore",
    country: "Singapore",
    city: "Singapore",
    state: "Central Singapore",
    postalCode: "018956"
  });
});

test("rejects invalid Places requests without calling Google", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return Response.json({});
  };
  const response = await worker.fetch(createPostRequest(
    { input: "S", sessionToken: "test-session-token" },
    {},
    "/places/autocomplete"
  ), env);

  assert.equal(response.status, 400);
  assert.equal(upstreamCalled, false);
});

test("reports missing Google Maps API configuration", async () => {
  const { GOOGLE_MAPS_API_KEY: omittedKey, ...incompleteEnv } = env;
  const response = await worker.fetch(createPostRequest(
    { input: "Singapore", sessionToken: "test-session-token" },
    {},
    "/places/autocomplete"
  ), incompleteEnv);

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/);
});

test("requires a selected Google Place ID for inquiry submissions", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return Response.json({ success: true });
  };
  const response = await worker.fetch(createPostRequest({ ...validInquiry, placeId: "" }), env);

  assert.equal(response.status, 400);
  assert.equal(upstreamCalled, false);
});


test("accepts a phone-only inquiry", async () => {
  globalThis.fetch = async () => Response.json({ success: true, submissionDateTime: "2026-12-19 10:00:00 UTC" });
  const response = await worker.fetch(createPostRequest({ ...validInquiry, email: "" }), env);
  assert.equal(response.status, 200);
});

test("accepts an email-only inquiry", async () => {
  globalThis.fetch = async () => Response.json({ success: true, submissionDateTime: "2026-12-19 10:00:00 UTC" });
  const response = await worker.fetch(createPostRequest({ ...validInquiry, phone: "" }), env);
  assert.equal(response.status, 200);
});

test("rejects inquiries with no phone or email", async () => {
  globalThis.fetch = async () => {
    throw new Error("Should not forward invalid inquiry");
  };
  const response = await worker.fetch(createPostRequest({ ...validInquiry, phone: "", email: "" }), env);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Please enter a phone number or provide your Gmail address.");
});

test("rejects invalid phone or email format", async () => {
  let response = await worker.fetch(createPostRequest({ ...validInquiry, phone: "abc", email: "" }), env);
  assert.equal(response.status, 400);
  response = await worker.fetch(createPostRequest({ ...validInquiry, phone: "", email: "not-an-email" }), env);
  assert.equal(response.status, 400);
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

function createPostRequest(body, extraHeaders = {}, path = "/inquiry") {
  return new Request("https://proxy.example" + path, {
    method: "POST",
    headers: {
      Origin: allowedOrigin,
      "Content-Type": "application/json",
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
}
