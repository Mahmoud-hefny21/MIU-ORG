# MIU Smart Queue

React and Express application for MIU arrival reservations, separate service queues and staff operations.

Visitors choose a date and can arrive from 8:30 AM to 3:00 PM Cairo time. Capacity is set per service per day. The ticket QR carries the booked date and a unique code, and changing the date invalidates the previous pass.

## Run locally

Requires Node.js 22.13+, npm and a configured database. Fill in `.env` before starting.

    npm install
    npm run dev

Open http://localhost:5173. The development command builds the frontend and serves it with the API on the same port. Rerun the command after changing frontend files. Use the provisioning command below to create the first administrator.

`npm start` uses the same local command and address.

## Try the admission portal demo

    npm run demo:portal

Open http://127.0.0.1:5181. A pretend admission portal books placement tests and opens the site with the applicant signed in. It uses in-memory data and does not read `.env`.

The real portal connects with `ADMISSION_PORTAL_KEY`, sent as `Authorization: Bearer <key>` with JSON bodies:

| Call | Body |
| --- | --- |
| `PUT /api/portal/bookings/:bookingNumber` | `status` (`confirmed` or `cancelled`), `applicantNumber`, `name`, `faculty`, `testType`, `date` (YYYY-MM-DD), `time` (HH:MM, Cairo), `room` |
| `PUT /api/portal/applicants/:applicantNumber/decision` | `decision`: `pending`, `documents_pending` (accepted, documents not submitted yet), `accepted` (visits open) or `rejected` |
| `POST /api/portal/sign-in-links` | `bookingNumber`, and `page`: `ticket` (default) for "View your test QR" or `visit` for "Book your visit now" after acceptance. Returns a `url` that works once, for two minutes |

Set `PUBLIC_URL` to the public site address, because sign-in links use it. These field names are provisional until MIU documents its portal.

## Use local MySQL

Create a dedicated empty MySQL database and account, copy `.env.example` to `.env` if it is missing, set `APP_MODE=local` and set `MYSQL_URL` (for example `mysql://queue_user:PASSWORD@127.0.0.1:3306/miu_smart_queue`, with URL-encoded credentials). The server initializes its schema on startup. For a remote TLS-enabled Azure Database for MySQL instance, set `MYSQL_SSL_CA` to the path of its trusted CA certificate. Set `APP_ORIGINS` to your exact browser origin and use `COOKIE_SECURE=true` with HTTPS.

Create the first administrator with their MIU Workspace email:

    node --env-file=.env scripts/provision-account.js admin administrator@miuegypt.edu.eg "Queue Administrator"

The administrator signs in with Google and opens **Accounts & roles** to add applicants, advising students and staff. Use **Usher · Room 007** and **Usher · Room OOB** for room-specific access. Local staff accounts previously created with a username and password need an email-based account before they can sign in. Applicants can also be provisioned with a password provided over stdin using `(Read-Host 'New password' -MaskInput) | node --env-file=.env scripts/provision-account.js applicant applicant01 'Applicant Name'` in PowerShell 7. For an advising invitation via the CLI:

    node --env-file=.env scripts/provision-account.js student student@miuegypt.edu.eg "Student Name"

Create a Google Web client for the exact origin and put the Client ID in `GOOGLE_CLIENT_ID`. The API checks the token audience, verified email and MIU Workspace domain. On first sign-in, a verified MIU account is created with the student role. Existing role assignments and disabled accounts are respected. Password sign-in in local mode is reserved for applicants.

Choose **Internal** for a Google Cloud project owned by the MIU Workspace organization. If using an external project for a pilot, choose **External** and add your MIU test accounts in Audience while the app is in Testing. Create a **Web application** client and add `http://localhost` and `http://localhost:5173` to **Authorized JavaScript origins**. The app uses a browser callback, so leave redirect URIs empty. Use the deployed HTTPS origin when testing Google sign-in from a phone.

Use **MySQL Server** locally and **Azure Database for MySQL Flexible Server** on Azure. Set `DATABASE_PROVIDER=local` or `DATABASE_PROVIDER=azure`, then fill in the matching `MYSQL_*` or `AZURE_MYSQL_*` fields. For Azure, set `AZURE_MYSQL_SSL_CA` to the trusted CA file. An existing `MYSQL_URL` overrides the individual connection fields.

## Use Azure SQL Database or Microsoft SQL Server

Set `DATABASE_PROVIDER=azure-sql` for Azure SQL or `DATABASE_PROVIDER=sqlserver` for a local SQL Server. Fill in the matching `AZURE_SQL_*` or `SQLSERVER_*` variables, then set `APP_MODE=local`. The SQL login needs access to the selected database and permission to create the initial tables and indexes. Azure SQL connections enforce TLS and validate the server certificate. Use the administrator provisioning command above against the same environment before signing in with Google.

Set `ONESIGNAL_APP_ID`, `ONESIGNAL_API_KEY`, `ONESIGNAL_ALIAS_SECRET` (32+ random characters) and `PUBLIC_URL` for Web Push. Configure the same site origin and the worker scope `/push/` in OneSignal. A signed-in user enables push from the navigation. When an operator calls a ticket, the server sends a generic notification to the bound account. Push is best effort.

## Cloudinary campus photo

The site's `/brand/` image links redirect to Cloudinary on localhost and Vercel. The project uses the images in `miu-smart-queue/brand` from the default MIU cloud, or from `CLOUDINARY_CLOUD_NAME` when set. To override the campus photo, set `CLOUDINARY_CAMPUS_PUBLIC_ID` to its full public ID, including its folder. Public image delivery requires only the cloud name.

Restart the dev command after editing `.env`. The local development command uses port 5173. The hosted start command uses the configured `PORT`.

## Checks and deployment status

### Vercel deployment

Import the repository as a Vite project. `vercel.json` builds `dist`, routes `/api` to the Node function and serves client routes from `index.html`. Keep `.env` local and configure the deployment's environment in Vercel:

- Set `APP_MODE=local`, `DATABASE_PROVIDER=neon`, `DATABASE_URL` to the Neon connection string, and `COOKIE_SECURE=true`.
- Set `GOOGLE_CLIENT_ID` and add the final HTTPS site origin under Google's **Authorized JavaScript origins**. The browser callback does not need a redirect URI.
- Add the final HTTPS origin to `APP_ORIGINS` and `PUBLIC_URL`. Add Cloudinary or OneSignal variables if using those integrations.
- Remove the Azure upstream settings when the Vercel API connects directly to Neon. Verify `/api/session` on the deployed URL before testing Google sign-in. If starting with an empty database, provision the first MIU administrator before inviting other users.

Account sessions in database mode are stored in SQL so they work across function instances.

### Legacy deployment with an Azure App Service backend

Use this option if Vercel's dynamic outbound addresses cannot reach Azure SQL. For a test deployment within free quotas, create an Azure App Service Web App on the **Free F1** plan only if the portal offers it. Keep the existing Azure SQL free offer with overage billing disabled. App Service F1 has daily quotas and no production SLA.

1. Connect `main` from this repository to the Web App, using the Node.js stack and `npm run start:hosted`. Set `BIND_HOST=0.0.0.0`, `APP_MODE=local`, `DATABASE_PROVIDER=azure-sql`, `COOKIE_SECURE=true`, `APP_ORIGINS` and `PUBLIC_URL` to the Vercel site origin. Add the `AZURE_SQL_*` connection values and `GOOGLE_CLIENT_ID` through App Service environment variables.
2. In the Web App's properties, copy its **Outbound IP addresses**. Add rules for just those addresses on the Azure SQL server. The IP list can change if the plan or hosting configuration changes.
3. Generate a random `API_PROXY_SECRET` for this deployment and store it as a secret on both hosts. Set `API_UPSTREAM_URL` in Vercel to the Web App's HTTPS origin and redeploy. The browser still uses the Vercel domain for login and API requests.
4. Verify `/api/config` through the Vercel domain before testing Google Sign-In. The Vercel domain stays in Google’s Authorized JavaScript origins.

    npm test
    npm run build

The [implementation plan](docs/IMPLEMENTATION_PLAN.md) records MIU integration dependencies. The selected database persists the queue, provisioned accounts and sessions. MIU’s physical numbering and Next integration, applicant directory and advising invitation source require university connection details.

The Admissions workspace reuses the existing accounts and queue allocator. See the [Admissions rollout guide](docs/DEPLOYMENT_GUIDE.md) and [verification report](docs/TESTING_REPORT.md) for team setup, room numbering, assignment-based cutover and role walkthroughs.

