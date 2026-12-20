# Trust Factor Immigration Services website

This is a static HTML website. The inquiry form sends validated submissions
through a Cloudflare Worker to a Google Apps Script web app. Apps Script sends
the notification email with `MailApp`; no Gmail credentials or Apps Script
deployment URL are included in the website source.

## Customer portal setup

The customer portal uses Cloudflare D1 for accounts, service cases, replies,
sessions, and newsletter subscriptions.

1. Create a D1 database named `tfis-customer-portal`.
2. Run `npx wrangler d1 migrations apply tfis-customer-portal`.
3. Bind the database to the Worker as `DB`.
4. Add `ADMIN_EMAIL` and `ADMIN_PASSWORD` secrets to the Worker.
5. Replace `REPLACE_WITH_D1_DATABASE_ID` in `worker/wrangler.toml` with the
   database ID from Cloudflare.

Customer sign-up and sign-in are available at `customer.html`. The support
team can open `admin.html`, sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`,
view cases, change statuses, and reply to customers.

## Inquiry delivery setup

The public contact email shown on the site,
`trustfactorimmigrationservices@gmail.com`, is the suggested notification
recipient. The recipient is configured in Apps Script properties and can be
changed without editing the website.

### 1. Deploy the Google Apps Script

1. Create a project at [script.google.com](https://script.google.com/).
2. Replace the editor contents with [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. In **Project Settings**, set the time zone used for inquiry timestamps.
4. In **Project Settings → Script Properties**, add:
   - Property: `TFIS_INQUIRY_RECIPIENT`
   - Value: `trustfactorimmigrationservices@gmail.com` (or your preferred Gmail inbox)
5. Select **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone
6. Deploy, authorize the requested `MailApp` permission, and copy the web app URL ending in `/exec`. Anyone can reach the endpoint, so keep its server-side validation in place and do not put the URL in the frontend.

### 2. Deploy the Cloudflare Worker proxy (browser-only setup)

The site is static and cannot safely proxy requests itself. The free Worker
provides a same-origin-allowlisted CORS endpoint and checks Apps Script's JSON
delivery result before it tells the browser that an inquiry succeeded. It also
proxies Google Places API (New) autocomplete and place-detail requests so the
Google API key stays in a Worker secret and is never sent to the browser.

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/). Open
   **Workers & Pages → Create application → Create Worker**, give it a name
   (for example `tfis-inquiry-proxy`), and deploy the starter Worker.
2. Open that Worker and select **Edit code**. Replace the starter code with the
   entire contents of [`worker/src/index.js`](worker/src/index.js), then save
   and deploy. This source file is available in the repository after its
   integration changes are published.
3. In the Worker, open **Settings → Variables and Secrets** and add:
   - A text variable named `ALLOWED_ORIGIN`, set to your website's exact
     origin (scheme + domain only, no path or trailing slash). For a GitHub
     Pages site at `https://OWNER.github.io/trust-factor-website/`, use
     `https://OWNER.github.io`. Use the custom domain origin if applicable.
   - A secret named `GAS_WEB_APP_URL`, with the Apps Script `/exec` URL as its
     value. Keep this secret private; do not put it in website code.
   - A secret named `GOOGLE_MAPS_API_KEY`, with a Google Maps Platform API key
     that has **Places API (New)** enabled. Set up billing in Google Cloud and
     restrict the key to Places API (New). Use the key only from the Worker;
     do not add it to the static page. The Worker also restricts requests to
     `ALLOWED_ORIGIN`.
4. Save the settings and deploy the Worker again if Cloudflare prompts you.
   Copy its URL, which looks like
   `https://tfis-inquiry-proxy.ACCOUNT.workers.dev`.

### 3. Update the Google Apps Script

Replace the Apps Script editor contents with the updated
[`google-apps-script/Code.gs`](google-apps-script/Code.gs), then create a new
deployment version. The inquiry email now includes the selected Place ID and
available country, city, state, and postal-code details.

### 4. Connect and publish the website using GitHub in your browser

1. In GitHub, open `index.html` and click the pencil icon to edit it.
2. Find `INQUIRY_API_URL` and replace
   `https://YOUR-WORKER.workers.dev/inquiry` with your deployed Worker URL
   followed by `/inquiry`.
3. Commit the change. If the integration is on a pull request branch, commit
   the edit to that same branch and merge the pull request when ready.
   GitHub Pages will publish the updated page from its configured branch.

The form requires a location selected from Google Maps suggestions, customer
name, service, and description. The browser sends the formatted address, Place
ID, and available address components through the Worker to Apps Script. It
requires at least one valid phone number or Gmail address. It validates these
fields in the browser, Worker, and Apps Script; the hidden `website` field is a
honeypot. While sending, the submit button is disabled and displays a loading
message. The browser only displays success after the Worker reads an Apps
Script response with `success: true`.

## Testing

If you have Node.js, run the Worker unit tests locally (no package installation
is needed):

```sh
cd worker
npm test
```

After both services are deployed, submit the inquiry form with test contact
details and confirm the success status and received email. Also check:

- Empty required fields and malformed email/phone are rejected by the form.
- Unselected typed locations are rejected; successful location selection
  submits formatted address, Place ID, and available address components.
- The email includes name, email, phone, selected service, location details,
  message, and the server-generated submission date/time.
- A failed Worker/Apps Script request shows an error and does not clear the form.
- The form cannot be submitted again while the first request is pending.

You can check the deployed Worker without the browser using `curl`, replacing
the URL and `Origin` with your deployed values:

```sh
curl -i 'https://YOUR-WORKER.workers.dev/inquiry' \
  -H 'Origin: https://YOUR-WEBSITE-DOMAIN.example' \
  -H 'Content-Type: application/json' \
  --data '{"fullName":"Test Customer","email":"test@example.com","phone":"+1 202 555 0100","service":"USA B1/B2 Visa Assistance","location":"Omaha, NE, USA","placeId":"ChIJtestPlaceId","locationCountry":"United States","locationCity":"Omaha","locationState":"Nebraska","locationPostalCode":"68137","message":"Integration test","website":""}'
```

The response must contain `{"success":true,...}` for delivery to be considered
successful; a non-2xx response or `success: false` is a failure.
