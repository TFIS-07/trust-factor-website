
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

    // Password-reset email request
if (data && data.action === "sendPasswordReset") {
  return handlePasswordResetEmail(data);
}

// Admin notification email request
if (data && data.action === "sendAdminNotification") {
  return handleAdminNotification(data);
}



    // Existing website inquiry handling
    const inquiry = data;

    console.log("Received inquiry fields:", Object.keys(inquiry || {}));

    const validationError = validateInquiry(inquiry);

    if (validationError) {
      console.log("Inquiry validation failed:", validationError);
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
      "Email address: " + inquiry.email.trim(),
      "Phone number: " + inquiry.phone.trim(),
      "Immigration service selected: " + inquiry.service.trim(),
      "Country of interest: Not provided",
      "Customer message:",
      inquiry.message.trim(),
      "",
      "Submission date and time: " + submittedAt
    ].join("\n");

    MailApp.sendEmail({
      to: recipient,
      subject: "New TFIS website inquiry",
      body: body,
      replyTo: inquiry.email.trim(),
      name: "TFIS Website Inquiry"
    });

    return jsonResponse({
      success: true,
      submissionDateTime: submittedAt
    });

  } catch (error) {
    console.error("Unable to process TFIS request: " + error.message);

    return jsonResponse({
      success: false,
      error: "The request could not be processed. Please try again."
    });
  }
}


// Send customer password-reset email
function handlePasswordResetEmail(data) {
  const properties = PropertiesService.getScriptProperties();

  const configuredSecret = properties.getProperty("TFIS_RESET_SECRET");

  if (
    !configuredSecret ||
    typeof data.secret !== "string" ||
    data.secret !== configuredSecret
  ) {
    return jsonResponse({
      success: false,
      error: "Unauthorized request."
    });
  }

  const email = typeof data.email === "string"
    ? data.email.trim().toLowerCase()
    : "";

  const resetUrl = typeof data.resetUrl === "string"
    ? data.resetUrl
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

const validResetUrl =
  typeof resetUrl === "string" &&
  /^https:\/\/trustfactorimmigrationservices\.com\/customer\?token=[a-f0-9]{64}$/.test(resetUrl);

if (!validResetUrl) {
  return jsonResponse({
    success: false,
    error: "Invalid reset link."
  });
}

  const emailBody = [
    "Hello,",
    "",
    "We received a request to reset your TFIS Customer Portal password.",
    "",
    "Use the link below to choose a new password:",
    "",
    resetUrl,
    "",
    "This link is valid for 30 minutes and can only be used once.",
    "",
    "If you did not request a password reset, you can safely ignore this email.",
    "",
    "Regards,",
    "Trust Factor Immigration Services"
  ].join("\n");

  MailApp.sendEmail({
    to: email,
    subject: "TFIS Customer Portal - Password Reset",
    body: emailBody,
    name: "Trust Factor Immigration Services"
  });

  return jsonResponse({ success: true });
}


function validateInquiry(inquiry) {
  if (!inquiry || typeof inquiry !== "object" || Array.isArray(inquiry)) {
    return "Invalid inquiry data.";
  }

  const requiredFields = [
    "fullName",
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
  const email = inquiry.email.trim();
  const phone = inquiry.phone.trim();
  const service = inquiry.service.trim();
  const message = inquiry.message.trim();

  if (fullName.length < 2 || fullName.length > 100) {
    return "Please enter a valid full name.";
  }

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return "Please enter a valid email address.";
  }

  const phoneDigits = phone.replace(/\D/g, "");

  if (
    phone.length > 30 ||
    !/^\+?[0-9().\-\s]+$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    return "Please enter a valid phone number.";
  }

  if (!ALLOWED_SERVICES.includes(service)) {
    return "Please select a valid service.";
  }

  if (!message || message.length > 5000) {
    return "Please enter a message of 1 to 5000 characters.";
  }

  return "";
}


function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}


function handleAdminNotification(data) {
  const properties = PropertiesService.getScriptProperties();
  const configuredSecret = properties.getProperty("TFIS_RESET_SECRET");
  const recipient = properties.getProperty("TFIS_INQUIRY_RECIPIENT");

  if (
    !configuredSecret ||
    typeof data.secret !== "string" ||
    data.secret !== configuredSecret
  ) {
    return jsonResponse({ success: false, error: "Unauthorized request." });
  }

  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return jsonResponse({
      success: false,
      error: "Admin notification email is not configured."
    });
  }

  const event = data.event;

  if (event !== "new_case" && event !== "customer_reply") {
    return jsonResponse({ success: false, error: "Invalid notification event." });
  }

  function clean(value, maxLength) {
    return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  }

  const reference = clean(data.reference, 50);
  const customerName = clean(data.customerName, 100);
  const customerEmail = clean(data.customerEmail, 254);
  const subject = clean(data.subject, 200);
  const message = clean(data.message, 5000);

  if (
    !reference ||
    !customerName ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) ||
    !subject ||
    !message
  ) {
    return jsonResponse({
      success: false,
      error: "Incomplete notification details."
    });
  }

  const submittedAt = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd HH:mm:ss z"
  );

  const isNewCase = event === "new_case";

  const emailSubject = isNewCase
    ? "New TFIS Service Request - " + reference
    : "New Customer Reply - " + reference;

  const emailBody = [
    isNewCase
      ? "A new customer service request has been submitted."
      : "A customer has sent a new reply.",
    "",
    "Request Reference: " + reference,
    "Customer Name: " + customerName,
    "Customer Email: " + customerEmail,
    "Subject: " + subject,
    "",
    isNewCase ? "Customer Request:" : "Customer Reply:",
    message,
    "",
    "Notification Date: " + submittedAt,
    "",
    "Please sign in to the TFIS Admin Support Console to review this request.",
    "",
    "Trust Factor Immigration Services"
  ].join("\n");

  MailApp.sendEmail({
    to: recipient,
    subject: emailSubject,
    body: emailBody,
    name: "TFIS Admin Notifications"
  });

  return jsonResponse({ success: true });
}

