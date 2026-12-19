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

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN) {
      return jsonResponse(
        { success: false, error: "This website is not allowed to submit inquiries." },
        403
      );
    }

    const corsHeaders = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Cache-Control": "no-store",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "POST") {
      return jsonResponse({ success: false, error: "Method not allowed." }, 405, corsHeaders);
    }
    if (new URL(request.url).pathname !== "/inquiry") {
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

    const validationError = validateInquiry(inquiry);
    if (validationError) {
      return jsonResponse({ success: false, error: validationError }, 400, corsHeaders);
    }
    if (inquiry.website.trim()) {
      return jsonResponse({ success: false, error: "Unable to process this inquiry." }, 400, corsHeaders);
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

  const fields = ["fullName", "location", "email", "phone", "service", "message", "website"];
  if (fields.some((field) => typeof inquiry[field] !== "string")) {
    return "Please provide all required inquiry fields.";
  }

  const fullName = inquiry.fullName.trim();
  const location = inquiry.location.trim();
  const email = inquiry.email.trim();
  const phone = inquiry.phone.trim();
  const service = inquiry.service.trim();
  const message = inquiry.message.trim();
  const phoneDigits = phone.replace(/\D/g, "");

  if (fullName.length < 2 || fullName.length > 100) return "Please enter a valid customer name.";
  if (!location || location.length > 100) return "Please enter a valid location.";

  if (!phone && !email) {
    return "Please enter a phone number or provide your Gmail address.";
  }
  if (phone && (
    phone.length > 30 ||
    !/^\+?[0-9().\-\s]+$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  )) {
    return "Please enter a valid phone number.";
  }
  if (email && (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )) {
    return "Please enter a valid Gmail address.";
  }

  if (!ALLOWED_SERVICES.has(service)) return "Please select a valid service.";
  if (!message || message.length > 5000) return "Please enter a description of 1 to 5000 characters.";

  return "";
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
