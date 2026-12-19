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
    const path = new URL(request.url).pathname;
    if (!["/inquiry", "/places/autocomplete", "/places/details"].includes(path)) {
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

    if (path === "/places/autocomplete") {
      return handlePlacesAutocomplete(inquiry, env, corsHeaders);
    }
    if (path === "/places/details") {
      return handlePlaceDetails(inquiry, env, corsHeaders);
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

  const fields = [
    "fullName",
    "location",
    "placeId",
    "locationCountry",
    "locationCity",
    "locationState",
    "locationPostalCode",
    "email",
    "phone",
    "service",
    "message",
    "website"
  ];
  if (fields.some((field) => typeof inquiry[field] !== "string")) {
    return "Please provide all required inquiry fields.";
  }

  const fullName = inquiry.fullName.trim();
  const location = inquiry.location.trim();
  const placeId = inquiry.placeId.trim();
  const email = inquiry.email.trim();
  const phone = inquiry.phone.trim();
  const service = inquiry.service.trim();
  const message = inquiry.message.trim();
  const phoneDigits = phone.replace(/\D/g, "");

  if (fullName.length < 2 || fullName.length > 100) return "Please enter a valid customer name.";
  if (!location || location.length > 300 || !placeId || placeId.length > 300) {
    return "Please select a valid location from the Google Maps suggestions.";
  }
  if (
    inquiry.locationCountry.length > 100 ||
    inquiry.locationCity.length > 100 ||
    inquiry.locationState.length > 100 ||
    inquiry.locationPostalCode.length > 30
  ) {
    return "Please select a valid location from the Google Maps suggestions.";
  }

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
