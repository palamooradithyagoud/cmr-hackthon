# ANGADI WhatsApp OTP Microservice (`whatsapp-web.js`)

Dedicated Node.js WhatsApp Web bridge using **+91 73306 02101** for signup OTP delivery and `wa.me` sender-verified signup.

## Railway Hobby Plan Setup (2 Services in 1 Project)

1. **Service 1 — `backend` (Root Directory: `backend`)**
   - Uses `backend/railway.toml`
   - Environment variables:
     - `DATABASE_URL` = your Supabase Postgres connection string
     - `JWT_SECRET` = strong random secret
     - `CORS_ORIGINS` = your frontend URL(s)
     - `WHATSAPP_BOT_NUMBER=917330602101`
     - `WHATSAPP_SERVICE_URL=http://<whatsapp-service-private-domain>:3001` *(or `https://<whatsapp-service>.up.railway.app`)*
     - `WHATSAPP_WEBHOOK_SECRET=<same-shared-secret>`

2. **Service 2 — `whatsapp-service` (Root Directory: `whatsapp-service`)**
   - Uses `whatsapp-service/railway.toml` + `Dockerfile` (Chromium pre-installed)
   - **Attach a Railway Volume** mounted at:
     ```
     /app/.wwebjs_auth
     ```
     *(This preserves your WhatsApp QR login across redeploys.)*
   - Environment variables:
     - `PORT=3001`
     - `WHATSAPP_BOT_NUMBER=917330602101`
     - `WWEBJS_AUTH_PATH=/app/.wwebjs_auth`
     - `BACKEND_WEBHOOK_URL=http://<backend-private-domain>:8000/api/auth/whatsapp/webhook` *(or public backend URL)*
     - `WHATSAPP_WEBHOOK_SECRET=<same-shared-secret>`
     - `WHATSAPP_ADMIN_TOKEN=<optional-token-to-protect-/qr>`

3. **Pair WhatsApp Once**
   - Open `https://<whatsapp-service>.up.railway.app/qr` *(add `?token=<WHATSAPP_ADMIN_TOKEN>` if set)*
   - Scan the QR code using WhatsApp on **+91 73306 02101** -> **Linked Devices** -> **Link a Device**.
   - Once it says **Connected to WhatsApp (+917330602101)**, it stays paired across restarts via the Railway Volume.

## Local Development

```bash
npm install
npm start
```

Open `http://127.0.0.1:3001/qr` (or scan the terminal QR) with **+91 73306 02101**.
