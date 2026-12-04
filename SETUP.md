# Put GariFix live on Cloudflare

This repository is ready for Cloudflare Workers. The app files are served as-is, and everything under `/api/` runs the GariFix server (`src/`): accounts, SMS sign-in codes, jobs, photos and live updates.

## 1. Connect the repository (about 5 minutes)

1. Sign in at **dash.cloudflare.com** (a free account is enough).
2. Go to **Workers & Pages** and choose **Create** → **Import a repository**.
3. Connect GitHub when asked, and pick **gilbertmokua02/garifix**.
4. Leave the build settings as they are (deploy command `npx wrangler deploy`) and choose **Deploy**.
5. When it finishes, Cloudflare shows your link, for example `https://garifix.<your-name>.workers.dev`.

From now on, every change pushed to GitHub deploys automatically.

## 2. Settings (Worker → Settings → Variables and Secrets)

| Name | Type | Value |
|---|---|---|
| `ADMIN_PHONES` | Text | Your phone number, e.g. `0712345678`. This number gets the Admin tab. Separate several with commas. |
| `TEST_NUMBERS` | Text | Optional, for testing without SMS: `0700000001:1234,0700000002:5678` (number:fixed code). Remove before launch. |
| `SMS_PROVIDER` | Text | `sandbox` while testing with Africa's Talking, then `africastalking` to send real SMS. |
| `AT_USERNAME` | Text | `sandbox` in sandbox mode, otherwise your Africa's Talking app username. |
| `AT_API_KEY` | **Secret** | Your Africa's Talking API key. |
| `AT_SENDER_ID` | Text | Optional. Your approved sender name, e.g. `GARIFIX`. |
| `CODE_PEPPER` | **Secret** | Any long random text. Keep it the same once set. |

Until `SMS_PROVIDER` is set, only the `TEST_NUMBERS` can sign in, and other numbers get the message "SMS sign-in is not switched on yet".

## 3. SMS codes (Africa's Talking)

1. Create an account at **africastalking.com** and create a team and an app.
2. Copy the app's **username** and generate an **API key**.
3. Top up the account (each sign-in code is one SMS).
4. Put the values in the settings above and set `SMS_PROVIDER` to `africastalking`.

The code is always sent to exactly the number the person typed, in the form +2547XXXXXXXX.

## 4. Payments

Clients pay the fundi directly after the job, to the M-Pesa number or Till the fundi saved in their profile, and the fundi confirms receipt in the app. Automatic M-Pesa prompts (STK Push) can be added later, once GariFix has its own Paybill or Till and Daraja production access.

## What the server protects

- Sign-in needs a code sent by SMS to that exact number: codes expire after 10 minutes, are locked after 5 wrong tries, and are rate limited.
- A client's phone number is only shown to the fundi who accepted their job. Job codes are never sent to fundis.
- Open requests show only an approximate location (about 1 km) until a fundi accepts.
- Every job step is checked on the server: only the client can approve, only the fundi can send a quote, call-out fees come from the fundi's saved profile, and so on.
- Fundi phone and M-Pesa numbers are not public.
