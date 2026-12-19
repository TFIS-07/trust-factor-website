const NOTIFICATION_EMAIL = "trustfactorimmigrationservices@gmail.com";
const INQUIRY_TIME_ZONE = "America/Chicago";
const REQUEST_ID_PATTERN = /^[a-f0-9]{32}$/;
const ALLOWED_SERVICES = [
  "USA B1/B2 Visa Assistance",
  "Immigration Documentation",
  "New Passport Application",
  "Passport Renewal",
  "Domestic Flight Booking",
  "International Flight Booking",
  "Other Services"
];

function doPost(event) {
  const cache = CacheService.getScriptCache();
  let inquiry;

  try {
    inquiry = JSON.parse(event.postData.contents);
  } catch (error) {
    console.error("Invalid inquiry JSON.");
    return textResponse("invalid");
  }

  if (!inquiry || typeof inquiry !== "object" || Array.isArray(inquiry)) {
    return textResponse("invalid");
  }

  const requestId = String(inquiry.requestId || "");
  if (!REQUEST_ID_PATTERN.test(requestId)) return textResponse("invalid");

  const statusKey = "tfis_inquiry_" + requestId;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return textResponse("busy");

  try {
    if (cache.get(statusKey)) return textResponse("duplicate");
    cache.put(statusKey, "processing", 21600);
  } finally {
    lock.releaseLock();
  }

  try {
    const validated = validateInquiry(inquiry);
    if (validated.website) {
      cache.put(statusKey, "error", 21600);
      return textResponse("rejected");
    }

    const submittedAt = Utilities.formatDate(
      new Date(),
      INQUIRY_TIME_ZONE,
      "yyyy-MM-dd HH:mm:ss z"
    );
    const body = [
      "New inquiry from the Trust Factor Immigration Services website",
      "",
      "Customer full name: " + validated.name,
      "Email address: " + validated.email,
      "Phone number: " + (validated.phone || "Not provided"),
      "Immigration service selected: " + validated.service,
      "Country of interest: " + validated.country,
      "",
      "Customer message:",
      validated.message,
      "",
      "Submission date and time: " + submittedAt
    ].join("\n");

    MailApp.sendEmail({
      to: NOTIFICATION_EMAIL,
      replyTo: validated.email,
      subject: "New website inquiry - " + validated.service,
      body: body
    });

    cache.put(statusKey, "success", 21600);
    return textResponse("sent");
  } catch (error) {
    console.error("Inquiry processing failed: " + error.message);
    cache.put(statusKey, "error", 21600);
    return textResponse("failed");
  }
}

function doGet(event) {
  const requestId = String(event.parameter.requestId || "");
  const callback = String(event.parameter.callback || "");
  if (!REQUEST_ID_PATTERN.test(requestId) ||
      !/^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
    return ContentService.createTextOutput("/* invalid status request */")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  const status = CacheService.getScriptCache().get("tfis_inquiry_" + requestId) || "pending";
  const response = { requestId: requestId, status: status };
  return ContentService.createTextOutput(
    callback + "(" + JSON.stringify(response) + ");"
  ).setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function validateInquiry(inquiry) {
  const value = function(key) {
    return String(inquiry[key] || "").trim();
  };
  const data = {
    name: value("name"),
    email: value("email"),
    phone: value("phone"),
    service: value("service"),
    country: value("country"),
    message: value("message"),
    website: value("website")
  };

  if (data.website) return data;
  if (!data.name || data.name.length > 120) throw new Error("Invalid name.");
  if (data.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    throw new Error("Invalid email.");
  }
  if (data.phone.length > 40 ||
      (data.phone && !/^[+()0-9 .-]{7,40}$/.test(data.phone))) {
    throw new Error("Invalid phone.");
  }
  if (ALLOWED_SERVICES.indexOf(data.service) === -1) {
    throw new Error("Invalid service.");
  }
  if (!data.country || data.country.length > 100) {
    throw new Error("Invalid country.");
  }
  if (!data.message || data.message.length > 4000) {
    throw new Error("Invalid message.");
  }

  return data;
}

function textResponse(value) {
  return ContentService.createTextOutput(value)
    .setMimeType(ContentService.MimeType.TEXT);
}
