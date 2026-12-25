const ALLOWED_SERVICES = new Set([
  "USA B1/B2 Visa Assistance",
  "Immigration Documentation",
  "New Passport Application",
  "Passport Renewal",
  "Domestic Flight Booking",
  "International Flight Booking",
  "Other Services"
]);

const MAX_BODY_BYTES = 32 * 1024;
const PLACES_AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const PLACES_DETAILS_BASE_URL = "https://places.googleapis.com/v1/places/";
const PLACES_DETAILS_FIELD_MASK = "id,formattedAddress,addressComponents";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigin =
      typeof env.ALLOWED_ORIGIN === "string"
        ? env.ALLOWED_ORIGIN.trim().replace(/\/$/, "")
        : "";
    const isAllowedOrigin = Boolean(allowedOrigin) && origin === allowedOrigin;

    // Only return the allow-origin header to the exact configured website.
    const corsHeaders = {
      ...(isAllowedOrigin
        ? { "Access-Control-Allow-Origin": allowedOrigin }
        : {}),
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      "Cache-Control": "no-store",
      "Vary": "Origin"
    };

    // CORS preflight must be handled before normal request/origin processing.
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: isAllowedOrigin ? 204 : 403,
        headers: corsHeaders
      });
    }

    // Reject requests that do not come from the configured website.
    if (!isAllowedOrigin) {
      return jsonResponse(
        { success: false, error: "This website is not allowed to submit inquiries." },
        403,
        corsHeaders
      );
    }
    const path = new URL(request.url).pathname;
    if (path.startsWith("/portal/") || path.startsWith("/admin/")) {
      return handlePortalRequest(request, env, corsHeaders);
    }
    if (request.method !== "POST") {
      return jsonResponse({ success: false, error: "Method not allowed." }, 405, corsHeaders);
    }
    if (!["/inquiry", "/places/autocomplete", "/places/details", "/subscribe"].includes(path)) {
      return jsonResponse({ success: false, error: "Not found." }, 404, corsHeaders);
    }
    const contentType = request.headers.get("Content-Type") || "";
    if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
      return jsonResponse({ success: false, error: "Content-Type must be application/json." }, 415, corsHeaders);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse({ success: false, error: "The inquiry is too large." }, 413, corsHeaders);
    }

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
      return jsonResponse({ success: false, error: "The inquiry is too large." }, 413, corsHeaders);
    }

    let inquiry;
    try {
      inquiry = JSON.parse(rawBody);
    } catch (error) {
      return jsonResponse({ success: false, error: "Invalid JSON request." }, 400, corsHeaders);
    }
    console.log("INQUIRY RECEIVED:", JSON.stringify(inquiry));

    if (path === "/subscribe") {
      return handleSubscription(inquiry, env, corsHeaders);
    }
    if (path === "/places/autocomplete") {
      return handlePlacesAutocomplete(inquiry, env, corsHeaders);
    }
    if (path === "/places/details") {
      return handlePlaceDetails(inquiry, env, corsHeaders);
    }

 const validationError = validateInquiry(inquiry);

if (validationError) {
  return jsonResponse(
    { success: false, error: validationError },
    400,
    corsHeaders
  );
}

if ((inquiry.website || "").trim()) {
  return jsonResponse(
    { success: false, error: "Unable to process this inquiry." },
    400,
    corsHeaders
  );
}

    let appsScriptUrl;
    try {
      appsScriptUrl = new URL(env.GAS_WEB_APP_URL);
    } catch (error) {
      return jsonResponse({ success: false, error: "The inquiry service is not configured." }, 500, corsHeaders);
    }
    if (
      appsScriptUrl.origin !== "https://script.google.com" ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(appsScriptUrl.pathname)
    ) {
      return jsonResponse({ success: false, error: "The inquiry service is not configured." }, 500, corsHeaders);
    }

    try {
      const upstreamResponse = await fetch(appsScriptUrl.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inquiry),
        redirect: "follow"
      });
      const responseText = await upstreamResponse.text();
      let result;
      try {
        result = JSON.parse(responseText);
      } catch (error) {
        return jsonResponse(
          { success: false, error: "The inquiry service returned an invalid response." },
          502,
          corsHeaders
        );
      }

      if (!upstreamResponse.ok || !result || result.success !== true) {
        return jsonResponse(
          {
            success: false,
            error: result && typeof result.error === "string"
              ? result.error
              : "The inquiry could not be delivered. Please try again."
          },
          502,
          corsHeaders
        );
      }

      return jsonResponse(
        { success: true, submissionDateTime: result.submissionDateTime },
        200,
        corsHeaders
      );
    } catch (error) {
      return jsonResponse(
        { success: false, error: "The inquiry service is unavailable. Please try again." },
        502,
        corsHeaders
      );
    }
  }
};

function validateInquiry(inquiry) {
  if (!inquiry || typeof inquiry !== "object" || Array.isArray(inquiry)) {
    return "Invalid inquiry data.";
  }

  const fields = [
    "fullName",
    "email",
    "phone",
    "service",
    "message",
    "website"
  ];

const missingFields = fields.filter(
  field => typeof inquiry[field] !== "string"
);

if (missingFields.length > 0) {
  console.log("MISSING INQUIRY FIELDS:", JSON.stringify(missingFields));
  return "Please provide all required inquiry fields.";
}

  const fullName = inquiry.fullName.trim();
  const email = inquiry.email.trim();
  const phone = inquiry.phone.trim();
  const service = inquiry.service.trim();
  const message = inquiry.message.trim();
  const phoneDigits = phone.replace(/\D/g, "");

  if (fullName.length < 2 || fullName.length > 100) {
    return "Please enter a valid customer name.";
  }

  if (!email && !phone) {
    return "Please provide an email address or phone number.";
  }

  if (email && (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )) {
    return "Please enter a valid email address.";
  }

  if (phone && (
    phone.length > 30 ||
    !/^\+?[0-9().\-\s]+$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  )) {
    return "Please enter a valid phone number.";
  }

  if (!ALLOWED_SERVICES.has(service)) {
    return "Please select a valid service.";
  }

  if (!message || message.length > 5000) {
    return "Please enter a message of 1 to 5000 characters.";
  }

  return "";
}

async function handlePlacesAutocomplete(payload, env, corsHeaders) {
  const input = payload && typeof payload.input === "string" ? payload.input.trim() : "";
  const sessionToken = payload && typeof payload.sessionToken === "string" ? payload.sessionToken : "";
  const apiKey = typeof env.GOOGLE_MAPS_API_KEY === "string" ? env.GOOGLE_MAPS_API_KEY.trim() : "";
  if (input.length < 2 || input.length > 200 || !isValidSessionToken(sessionToken)) {
    return jsonResponse({ error: "Enter at least two characters to search for a location." }, 400, corsHeaders);
  }
  if (!apiKey) {
    return jsonResponse({ error: "Google Maps location search is not configured." }, 503, corsHeaders);
  }

  try {
    const response = await fetch(PLACES_AUTOCOMPLETE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey
      },
      body: JSON.stringify({
        input,
        sessionToken,
        includeQueryPredictions: false
      })
    });
    const result = await readGoogleResponse(response);
    if (!response.ok || !result || result.error) {
      return jsonResponse({ error: "Google Maps could not retrieve location suggestions." }, 502, corsHeaders);
    }

    const suggestions = (Array.isArray(result.suggestions) ? result.suggestions : [])
      .map(suggestion => suggestion.placePrediction)
      .filter(prediction => prediction && typeof prediction.placeId === "string")
      .map(prediction => ({
        placeId: prediction.placeId,
        primaryText: prediction.structuredFormat &&
          prediction.structuredFormat.mainText &&
          prediction.structuredFormat.mainText.text
          ? prediction.structuredFormat.mainText.text
          : prediction.text && prediction.text.text
            ? prediction.text.text
            : "",
        secondaryText: prediction.structuredFormat &&
          prediction.structuredFormat.secondaryText &&
          prediction.structuredFormat.secondaryText.text
          ? prediction.structuredFormat.secondaryText.text
          : ""
      }))
      .filter(suggestion => suggestion.primaryText);

    return jsonResponse({ suggestions }, 200, corsHeaders);
  } catch (error) {
    return jsonResponse(
      { error: "Google Maps location suggestions are temporarily unavailable." },
      502,
      corsHeaders
    );
  }
}

async function handlePlaceDetails(payload, env, corsHeaders) {
  const placeId = payload && typeof payload.placeId === "string" ? payload.placeId.trim() : "";
  const sessionToken = payload && typeof payload.sessionToken === "string" ? payload.sessionToken : "";
  const apiKey = typeof env.GOOGLE_MAPS_API_KEY === "string" ? env.GOOGLE_MAPS_API_KEY.trim() : "";
  if (!placeId || placeId.length > 300 || /[\u0000-\u001f]/.test(placeId) || !isValidSessionToken(sessionToken)) {
    return jsonResponse({ error: "Select a valid Google Maps location." }, 400, corsHeaders);
  }
  if (!apiKey) {
    return jsonResponse({ error: "Google Maps location search is not configured." }, 503, corsHeaders);
  }

  try {
    const url = new URL(PLACES_DETAILS_BASE_URL + encodeURIComponent(placeId));
    url.searchParams.set("sessionToken", sessionToken);
    const response = await fetch(url.toString(), {
      headers: {
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": PLACES_DETAILS_FIELD_MASK
      }
    });
    const result = await readGoogleResponse(response);
    if (!response.ok || !result || result.error || !result.formattedAddress) {
      return jsonResponse({ error: "Google Maps could not retrieve the selected location." }, 502, corsHeaders);
    }

    const components = Array.isArray(result.addressComponents) ? result.addressComponents : [];
    const component = type => {
      const match = components.find(addressComponent =>
        Array.isArray(addressComponent.types) && addressComponent.types.includes(type)
      );
      return match && typeof match.longText === "string" ? match.longText : "";
    };
    const city = component("locality") || component("postal_town") ||
      component("sublocality_level_1") || component("administrative_area_level_2");

    return jsonResponse({
      placeId: result.id || placeId,
      formattedAddress: result.formattedAddress,
      country: component("country"),
      city,
      state: component("administrative_area_level_1"),
      postalCode: component("postal_code")
    }, 200, corsHeaders);
  } catch (error) {
    return jsonResponse(
      { error: "Google Maps location details are temporarily unavailable." },
      502,
      corsHeaders
    );
  }
}

async function handleSubscription(payload, env, corsHeaders) {
  if (!env.DB) return jsonResponse({ success: false, error: "Customer accounts are not configured." }, 503, corsHeaders);
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (name.length < 2 || name.length > 100) {
    return jsonResponse({ success: false, error: "Please enter a valid name." }, 400, corsHeaders);
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ success: false, error: "Please enter a valid email address." }, 400, corsHeaders);
  }

  try {
    await env.DB.prepare(
      "INSERT INTO newsletter_subscribers (name, email) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name"
    ).bind(name, email).run();
    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (error) {
    return jsonResponse({ success: false, error: "Subscription could not be saved." }, 500, corsHeaders);
  }
}

async function handlePortalRequest(request, env, corsHeaders) {
  if (!env.DB) {
    return jsonResponse({ success: false, error: "Customer portal is not configured." }, 503, corsHeaders);
  }

  const url = new URL(request.url);
  const path = url.pathname;
  let payload = {};
  if (request.method === "POST") {
    const contentType = request.headers.get("Content-Type") || "";
    if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
      return jsonResponse({ success: false, error: "Content-Type must be application/json." }, 415, corsHeaders);
    }
    try {
      payload = await request.json();
    } catch (error) {
      return jsonResponse({ success: false, error: "Invalid JSON request." }, 400, corsHeaders);
    }
  }

  if (path === "/portal/signup" && request.method === "POST") {
    return signupCustomer(payload, env, corsHeaders);
  }
  if (path === "/portal/login" && request.method === "POST") {
    return loginCustomer(payload, env, corsHeaders);
  }
  
  if (path === "/portal/forgot-password" && request.method === "POST") {
    return forgotPassword(payload, env, corsHeaders);
  }

  if (path === "/portal/reset-password" && request.method === "POST") {
    return resetPassword(payload, env, corsHeaders);
  }

  if (path === "/admin/login" && request.method === "POST") {
    return loginAdmin(payload, env, corsHeaders);
  }

  const session = await getSession(request, env);
  if (!session) {
    return jsonResponse({ success: false, error: "Please sign in." }, 401, corsHeaders);
  }

  if (path === "/portal/me" && request.method === "GET" && session.role === "customer") {
    return jsonResponse({
      success: true,
      customer: { id: session.user_id, name: session.name, email: session.email }
    }, 200, corsHeaders);
  }
  if (path === "/portal/logout" && request.method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(session.token).run();
    return jsonResponse({ success: true }, 200, corsHeaders);
  }
  if (path === "/portal/cases" && request.method === "GET" && session.role === "customer") {
    const result = await env.DB.prepare(
      "SELECT id, reference, service, subject, description, status, priority, created_at, updated_at FROM cases WHERE customer_id = ? ORDER BY updated_at DESC"
    ).bind(session.user_id).all();
    return jsonResponse({ success: true, cases: result.results || [] }, 200, corsHeaders);
  }
  if (path === "/portal/cases" && request.method === "POST" && session.role === "customer") {
    return createCustomerCase(payload, session, env, corsHeaders);
  }
  if (/^\/portal\/cases\/[^/]+$/.test(path) && request.method === "GET" && session.role === "customer") {
    return getCustomerCase(path.split("/").pop(), session, env, corsHeaders);
  }
  if (/^\/portal\/cases\/[^/]+\/reply$/.test(path) && request.method === "POST" && session.role === "customer") {
    return addCaseReply(path.split("/")[3], session, "customer", payload.message, env, corsHeaders);
  }

  if (path === "/admin/cases" && request.method === "GET" && session.role === "admin") {
    const result = await env.DB.prepare(
      "SELECT c.id, c.reference, c.service, c.subject, c.status, c.priority, c.created_at, c.updated_at, u.name AS customer_name, u.email AS customer_email FROM cases c JOIN users u ON u.id = c.customer_id ORDER BY c.updated_at DESC"
    ).all();
    return jsonResponse({ success: true, cases: result.results || [] }, 200, corsHeaders);
  }
  if (/^\/admin\/cases\/[^/]+$/.test(path) && request.method === "GET" && session.role === "admin") {
    return getAdminCase(path.split("/").pop(), env, corsHeaders);
  }
  if (/^\/admin\/cases\/[^/]+\/reply$/.test(path) && request.method === "POST" && session.role === "admin") {
    return addCaseReply(path.split("/")[3], session, "admin", payload.message, env, corsHeaders);
  }
  if (/^\/admin\/cases\/[^/]+\/status$/.test(path) && request.method === "POST" && session.role === "admin") {
    return updateCaseStatus(path.split("/")[3], payload.status, env, corsHeaders);
  }

  return jsonResponse({ success: false, error: "Not found." }, 404, corsHeaders);
}

async function forgotPassword(payload, env, corsHeaders) {
  const email = typeof payload.email === "string"
    ? payload.email.trim().toLowerCase()
    : "";

  const genericResponse = {
    success: true,
    message: "If an account exists for that email, a password-reset link will be sent."
  };

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return jsonResponse({
      success: false,
      error: "Please enter a valid email address."
    }, 400, corsHeaders);
  }

  if (!env.TFIS_RESET_SECRET || !env.GAS_WEB_APP_URL) {
    console.error("Password reset service is not configured.");
    return jsonResponse(genericResponse, 200, corsHeaders);
  }

  try {
    const user = await env.DB.prepare(
      "SELECT id, email FROM users WHERE email = ? AND role = 'customer'"
    ).bind(email).first();

    // Do not reveal whether an account exists.
    if (!user) {
      return jsonResponse(genericResponse, 200, corsHeaders);
    }

    const token = randomHex(32);
    const tokenHash = await hashResetToken(token);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    await env.DB.prepare(
      "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)"
    ).bind(tokenHash, String(user.id), expiresAt).run();

    const resetUrl = new URL("https://trustfactorimmigrationservices.com/customer");
    resetUrl.searchParams.set("token", token);

    const appsScriptUrl = new URL(env.GAS_WEB_APP_URL);
    console.log("TFIS Apps Script deployment path:", appsScriptUrl.pathname);

    if (
      appsScriptUrl.origin !== "https://script.google.com" ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(appsScriptUrl.pathname)
    ) {
      throw new Error("Invalid Apps Script URL.");
    }

    const emailResponse = await fetch(appsScriptUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "sendPasswordReset",
        email: user.email,
        resetUrl: resetUrl.toString(),
        secret: env.TFIS_RESET_SECRET
      }),
      redirect: "follow"
    });

    const responseText = await emailResponse.text();
    console.log("TFIS EMAIL DEBUG:", emailResponse.status, responseText.substring(0, 500));
    console.log("TFIS password email response:", responseText);
    let emailResult;

    try {
      emailResult = JSON.parse(responseText);
    } catch (error) {
      throw new Error("Invalid email service response.");
    }

    if (!emailResponse.ok || !emailResult || emailResult.success !== true) {
      throw new Error("Password-reset email could not be sent.");
    }
    await env.DB.prepare(
  "DELETE FROM password_resets WHERE user_id = ? AND token_hash != ?"
).bind(String(user.id), tokenHash).run();

    return jsonResponse(genericResponse, 200, corsHeaders);

  } catch (error) {
    console.error("Password reset request failed:", error.message);
    return jsonResponse(genericResponse, 200, corsHeaders);
  }
}


async function resetPassword(payload, env, corsHeaders) {
  const token = typeof payload.token === "string" ? payload.token.trim() : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (!/^[a-f0-9]{64}$/.test(token)) {
    return jsonResponse({
      success: false,
      error: "This password-reset link is invalid or expired."
    }, 400, corsHeaders);
  }

  if (password.length < 8 || password.length > 128) {
    return jsonResponse({
      success: false,
      error: "Password must be 8 to 128 characters."
    }, 400, corsHeaders);
  }

  try {
    const tokenHash = await hashResetToken(token);
    const now = new Date().toISOString();

    const resetRecord = await env.DB.prepare(
      "SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?"
    ).bind(tokenHash, now).first();

    if (!resetRecord) {
      return jsonResponse({
        success: false,
        error: "This password-reset link is invalid or expired."
      }, 400, corsHeaders);
    }

    const passwordHash = await hashPassword(password);

    // Claim the token only once, even if two requests arrive together.
    const claimed = await env.DB.prepare(
      "UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?"
    ).bind(now, tokenHash, now).run();

    if (!claimed.meta.changes) {
      return jsonResponse({
        success: false,
        error: "This password-reset link has already been used or expired."
      }, 400, corsHeaders);
    }

        const updatedUser = await env.DB.prepare(
      "UPDATE users SET password_hash = ? WHERE id = ? AND role = 'customer'"
    ).bind(passwordHash, resetRecord.user_id).run();

    if (!updatedUser.meta.changes) {
      return jsonResponse({
        success: false,
        error: "Unable to update the customer password."
      }, 400, corsHeaders);
    }

    // Invalidate all existing sessions for this customer.
    await env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND role = 'customer'"
    ).bind(String(resetRecord.user_id)).run();

    // Remove any other outstanding reset tokens for this customer.
    await env.DB.prepare(
      "DELETE FROM password_resets WHERE user_id = ? AND token_hash != ?"
    ).bind(String(resetRecord.user_id), tokenHash).run();

    return jsonResponse({
      success: true,
      message: "Your password has been changed. Please sign in with your new password."
    }, 200, corsHeaders);

  } catch (error) {
    console.error("Password reset failed:", error.message);
    return jsonResponse({
      success: false,
      error: "Unable to reset your password. Please try again."
    }, 500, corsHeaders);
  }
}


async function hashResetToken(token) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );

  return bytesToHex(new Uint8Array(digest));
}
async function signupCustomer(payload, env, corsHeaders) {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (name.length < 2 || name.length > 100) return jsonResponse({ success: false, error: "Please enter a valid name." }, 400, corsHeaders);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ success: false, error: "Please enter a valid email address." }, 400, corsHeaders);
  if (password.length < 8 || password.length > 128) return jsonResponse({ success: false, error: "Password must be 8 to 128 characters." }, 400, corsHeaders);

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (existing) return jsonResponse({ success: false, error: "An account already exists for this email." }, 409, corsHeaders);

  const passwordHash = await hashPassword(password);
  const result = await env.DB.prepare(
    "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer') RETURNING id"
  ).bind(name, email, passwordHash).first();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO newsletter_subscribers (name, email) VALUES (?, ?) "
  ).bind(name, email).run();
  return createSession(result.id, "customer", name, email, env, corsHeaders);
}

async function loginCustomer(payload, env, corsHeaders) {
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const user = await env.DB.prepare(
    "SELECT id, name, email, password_hash FROM users WHERE email = ? AND role = 'customer'"
  ).bind(email).first();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return jsonResponse({ success: false, error: "Incorrect email or password." }, 401, corsHeaders);
  }
  return createSession(user.id, "customer", user.name, user.email, env, corsHeaders);
}

async function loginAdmin(payload, env, corsHeaders) {
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const adminEmail = typeof env.ADMIN_EMAIL === "string" ? env.ADMIN_EMAIL.trim().toLowerCase() : "";
  const adminPassword = typeof env.ADMIN_PASSWORD === "string" ? env.ADMIN_PASSWORD : "";
  if (!adminEmail || !adminPassword || email !== adminEmail || password !== adminPassword) {
    return jsonResponse({ success: false, error: "Incorrect admin credentials." }, 401, corsHeaders);
  }
  return createSession("admin", "admin", "TFIS Administrator", adminEmail, env, corsHeaders);
}

async function createSession(userId, role, name, email, env, corsHeaders) {
  const token = crypto.randomUUID().replaceAll("-", "") + randomHex(16);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (token, user_id, role, name, email, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(token, String(userId), role, name, email, expiresAt).run();
  return jsonResponse({
    success: true,
    token,
    customer: role === "customer" ? { id: userId, name, email } : null,
    role
  }, 200, corsHeaders);
}

async function getSession(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return null;
  const session = await env.DB.prepare(
    "SELECT token, user_id, role, name, email, expires_at FROM sessions WHERE token = ?"
  ).bind(token).first();
  if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
    if (session) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
    return null;
  }
  return session;
}

async function createCustomerCase(payload, session, env, corsHeaders) {
  const service = typeof payload.service === "string" ? payload.service.trim() : "";
  const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
  const description = typeof payload.description === "string" ? payload.description.trim() : "";
  if (!ALLOWED_SERVICES.has(service)) return jsonResponse({ success: false, error: "Please select a valid service." }, 400, corsHeaders);
  if (subject.length < 3 || subject.length > 150) return jsonResponse({ success: false, error: "Please enter a case subject." }, 400, corsHeaders);
  if (description.length < 10 || description.length > 5000) return jsonResponse({ success: false, error: "Please describe the request in 10 to 5000 characters." }, 400, corsHeaders);

  const reference = "TFIS-" + randomHex(4).toUpperCase();
  const result = await env.DB.prepare(
    "INSERT INTO cases (customer_id, reference, service, subject, description, status, priority) VALUES (?, ?, ?, ?, ?, 'Open', 'Normal') RETURNING id"
  ).bind(session.user_id, reference, service, subject, description).first();
  await env.DB.prepare(
    "INSERT INTO case_replies (case_id, author_role, author_name, message) VALUES (?, 'customer', ?, ?)"
  ).bind(result.id, session.name, description).run();
  return jsonResponse({ success: true, case: { id: result.id, reference } }, 200, corsHeaders);
}

async function getCustomerCase(caseId, session, env, corsHeaders) {
  const caseRecord = await env.DB.prepare(
    "SELECT id, reference, service, subject, description, status, priority, created_at, updated_at FROM cases WHERE id = ? AND customer_id = ?"
  ).bind(caseId, session.user_id).first();
  if (!caseRecord) return jsonResponse({ success: false, error: "Case not found." }, 404, corsHeaders);
  const replies = await env.DB.prepare(
    "SELECT id, author_role, author_name, message, created_at FROM case_replies WHERE case_id = ? ORDER BY created_at ASC"
  ).bind(caseId).all();
  return jsonResponse({ success: true, case: caseRecord, replies: replies.results || [] }, 200, corsHeaders);
}

async function getAdminCase(caseId, env, corsHeaders) {
  const caseRecord = await env.DB.prepare(
    "SELECT c.*, u.name AS customer_name, u.email AS customer_email FROM cases c JOIN users u ON u.id = c.customer_id WHERE c.id = ?"
  ).bind(caseId).first();
  if (!caseRecord) return jsonResponse({ success: false, error: "Case not found." }, 404, corsHeaders);
  const replies = await env.DB.prepare(
    "SELECT id, author_role, author_name, message, created_at FROM case_replies WHERE case_id = ? ORDER BY created_at ASC"
  ).bind(caseId).all();
  return jsonResponse({ success: true, case: caseRecord, replies: replies.results || [] }, 200, corsHeaders);
}

async function addCaseReply(caseId, session, authorRole, message, env, corsHeaders) {
  message = typeof message === "string" ? message.trim() : "";
  if (message.length < 1 || message.length > 5000) return jsonResponse({ success: false, error: "Reply must be 1 to 5000 characters." }, 400, corsHeaders);
  let caseRecord;
  if (authorRole === "customer") {
    caseRecord = await env.DB.prepare("SELECT id FROM cases WHERE id = ? AND customer_id = ?").bind(caseId, session.user_id).first();
  } else {
    caseRecord = await env.DB.prepare("SELECT id FROM cases WHERE id = ?").bind(caseId).first();
  }
  if (!caseRecord) return jsonResponse({ success: false, error: "Case not found." }, 404, corsHeaders);
  await env.DB.prepare(
    "INSERT INTO case_replies (case_id, author_role, author_name, message) VALUES (?, ?, ?, ?)"
  ).bind(caseId, authorRole, session.name, message).run();
  await env.DB.prepare("UPDATE cases SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(caseId).run();
  return jsonResponse({ success: true }, 200, corsHeaders);
}

async function updateCaseStatus(caseId, status, env, corsHeaders) {
  const allowed = new Set(["Open", "In Progress", "Waiting on Customer", "Resolved", "Closed"]);
  if (!allowed.has(status)) return jsonResponse({ success: false, error: "Invalid case status." }, 400, corsHeaders);
  const result = await env.DB.prepare(
    "UPDATE cases SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(status, caseId).run();
  if (!result.meta.changes) return jsonResponse({ success: false, error: "Case not found." }, 404, corsHeaders);
  return jsonResponse({ success: true }, 200, corsHeaders);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return "pbkdf2$100000$" + bytesToHex(salt) + "$" + bytesToHex(new Uint8Array(bits));
}

async function verifyPassword(password, encoded) {
  const parts = encoded.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    expected.length * 8
  );
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < actual.length; i++) mismatch |= actual[i] ^ expected[i];
  return mismatch === 0;
}

function randomHex(bytes) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  return new Uint8Array(hex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
}

function isValidSessionToken(sessionToken) {
  return /^[A-Za-z0-9._~-]{1,128}$/.test(sessionToken);
}

async function readGoogleResponse(response) {
  try {
    return await response.json();
  } catch (error) {
    return null;
  }
}

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}
