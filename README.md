# Trust Factor Immigration Services website

## Inquiry email integration

The site is static, so inquiry emails are sent by a Google Apps Script web app.
The frontend posts the form data to the app with `fetch`. Because Apps Script
does not provide a browser-readable CORS response, the page does not treat the
opaque `no-cors` response as proof of delivery. It checks the server-side result
through a JSONP status request and only shows success after `MailApp.sendEmail`
has completed.

### Deploy the Google Apps Script

1. Sign in to the Google account that should send and receive inquiry emails and
   open [script.google.com](https://script.google.com/).
2. Create a new project and replace the contents of `Code.gs` with the
   repository's `Code.gs` file.
3. In **Project Settings**, set the time zone to **America/Chicago** so the
   email's submission timestamp matches the business's local time.
4. Choose **Deploy → New deployment**, select **Web app**, set **Execute as**
   to your account, and set **Who has access** to **Anyone**. Deploy and
   authorize the requested MailApp permission.
5. Copy the deployed web app URL ending in `/exec`. In `index.html`, replace
   `PASTE_YOUR_GOOGLE_APPS_SCRIPT_WEB_APP_URL_HERE` in `APPS_SCRIPT_URL` with
   that URL. Commit/publish the updated page.

The receiving address is set in `Code.gs` as
`NOTIFICATION_EMAIL` (`trustfactorimmigrationservices@gmail.com`). No Gmail
password, API key, or private credential is placed in the website.

### Test the integration

1. Submit a test inquiry from the published site's Contact form using a real
   reply-to email address. A success message appears only after the Apps Script
   confirms that it sent the notification.
2. Check the recipient Gmail inbox (and Spam) for the inquiry. Verify the name,
   email, phone, selected service, country, message, and timestamp.
3. Try submitting with a required field empty; browser validation should stop
   the submission. While a request is processing, the button is disabled and
   displays a spinner to prevent duplicate clicks.
4. To check the honeypot, use browser developer tools to set the hidden
   `website` field to a value before submitting. The request should fail
   generically and no email should be sent.
5. If delivery fails, check **Apps Script → Executions** for the server-side
   error. Confirm the deployment is accessible to **Anyone**, the site uses the
   current `/exec` URL, and the script has MailApp authorization.

The web app is publicly callable so the static website can submit inquiries.
The backend validates field formats and lengths, restricts the service to the
form's options, uses a honeypot, and de-duplicates requests using a random
per-submission ID. Do not collect passport numbers, Social Security numbers,
financial details, or other sensitive identity information in this form.