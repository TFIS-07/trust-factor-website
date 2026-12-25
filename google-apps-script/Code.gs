
const ALLOWED_SERVICES = [
  "USA B1/B2 Visa Assistance",
  "Immigration Documentation",
  "New Passport Application",
  "Passport Renewal",
  "Domestic Flight Booking",
  "International Flight Booking",
  "Other Services"
];

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== "string") {
      return jsonResponse({ success: false, error: "Invalid request." });
    }

    const data = JSON.parse(e.postData.contents);

    // Handle password reset email separately.
    if (data && data.action === "sendPasswordReset") {
      return handlePasswordResetEmail(data);
    }

    // Existing inquiry handling.
    const inquiry = data;
    const validationError = validateInquiry(inquiry);

    if (validationError) {
      return jsonResponse({ success: false, error: validationError });
    }

    if (inquiry.website.trim()) {
      return jsonResponse({ success: false, error: "Unable to process this inquiry." });
    }

    const recipient = PropertiesService.getScriptProperties()
      .getProperty("TFIS_INQUIRY_RECIPIENT");

    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      console.error("TFIS_INQUIRY_RECIPIENT is missing or invalid.");
      return jsonResponse({
        success: false,
        error: "The inquiry service is not configured. Please contact us by email."
      });
    }

    const submittedAt = Utilities.formatDate(
      new Date(),
      Session.getScriptTimeZone(),
      "yyyy-MM-dd HH:mm:ss z"
    );

    const body = [
      "New website inquiry received",
      "",
      "Customer full name: " + inquiry.fullName.trim(),
      "Email address: " + (inquiry.email.trim() || "Not provided"),
      "Phone number: " + (inquiry.phone.trim() || "Not provided"),
      "Immigration service selected: " + inquiry.service.trim(),
      "Location: " + inquiry.location.trim(),
      "Google Place ID: " + inquiry.placeId.trim(),
      "Country: " + (inquiry.locationCountry.trim() || "Not provided"),
      "City / locality: " + (inquiry.locationCity.trim() || "Not provided"),
      "State / region: " + (inquiry.locationState.trim() || "Not provided"),
      "Postal code: " + (inquiry.locationPostalCode.trim() || "Not provided"),
      "Customer message:",
      inquiry.message.trim(),
      "",
      "Submission date and time: " + submittedAt
    ].join("\n");

    const emailOptions = {
      to: recipient,
      subject: "New TFIS website inquiry",
      body: body,
      name: "TFIS Website Inquiry"
    };

    if (inquiry.email.trim()) {
      emailOptions.replyTo = inquiry.email.trim();
    }

    MailApp.sendEmail(emailOptions);

    return jsonResponse({
      success: true,
      submissionDateTime: submittedAt
    });

  } catch (error) {
    console.error("Unable to process TFIS request: " + error.message);
    return jsonResponse({
      success: false,
      error: "The request could not be processed."
    });
  }
}


// Password reset email handler.
function handlePasswordResetEmail(data) {
  const properties = PropertiesService.getScriptProperties();

  const savedSecret = properties.getProperty("TFIS_RESET_SECRET");
  const suppliedSecret = typeof data.secret === "string" ? data.secret : "";

  if (!savedSecret || !suppliedSecret || savedSecret !== suppliedSecret) {
    console.error("Password reset request rejected: invalid secret.");
    return jsonResponse({
      success: false,
      error: "Unauthorized request."
    });
  }

  const email = typeof data.email === "string"
    ? data.email.trim().toLowerCase()
    : "";

  const resetUrl = typeof data.resetUrl === "string"
    ? data.resetUrl.trim()
    : "";

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid email address."
    });
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(resetUrl);
  } catch (error) {
    return jsonResponse({
      success: false,
      error: "Invalid reset link."
    });
  }

  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== "trustfactorimmigrationservices.com" ||
    parsedUrl.pathname !== "/customer" ||
    !parsedUrl.searchParams.get("token")
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid reset link."
    });
  }

  const body = [
    "Hello,",
    "",
    "We received a request to reset your TFIS Customer Portal password.",
    "",
    "Click the link below to create your new password:",
    "",
    resetUrl,
    "",
    "For your security, this link expires in 30 minutes and can only be used once.",
    "",
    "If you did not request this password reset, please ignore this email.",
    "",
    "Trust Factor Immigration Services"
  ].join("\n");

  MailApp.sendEmail({
    to: email,
    subject: "TFIS Customer Portal - Password Reset",
    body: body,
    name: "Trust Factor Immigration Services"
  });

  return jsonResponse({ success: true });
}


// Existing inquiry validation preserved.
function validateInquiry(inquiry) {
  if (!inquiry || typeof inquiry !== "object" || Array.isArray(inquiry)) {
    return "Invalid inquiry data.";
  }

  const requiredFields = [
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

  for (const field of requiredFields) {
    if (typeof inquiry[field] !== "string") {
      return "Please provide all required inquiry fields.";
    }
  }

  const fullName = inquiry.fullName.trim();
  const location = inquiry.location.trim();
  const placeId = inquiry.placeId.trim();
  const email = inquiry.email.trim();
  const phone = inquiry.phone.trim();
  const service = inquiry.service.trim();
  const message = inquiry.message.trim();

  if (fullName.length < 2 || fullName.length > 100) {
    return "Please enter a valid customer name.";
  }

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

  const phoneDigits = phone.replace(/\D/g, "");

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

  if (!ALLOWED_SERVICES.includes(service)) {
    return "Please select a valid service.";
  }

  if (!message || message.length > 5000) {
    return "Please enter a description of 1 to 5000 characters.";
  }

  return "";
}


function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
