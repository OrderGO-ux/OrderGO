# Deploying OrderGO Int'l Express on Railway + Supabase

> **Security Note:** Never commit `.env` or paste your Telegram Bot Token into frontend JavaScript (`app.js`, `index.html`, or `config.js`). Store `TELEGRAM_BOT_TOKEN` and `GMAIL_APP_PASSWORD` **only** inside Railway **Variables**. Because you shared your bot token in chat, consider regenerating it in `@BotFather` (`/revoke`) before adding the new token to Railway.

## 1. Set Up Supabase Database
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
3. Copy your **Project URL** and **service_role key** (Project Settings → API).

## 2. Set Up Gmail SMTP (`ordergointernationalexpress@gmail.com`)
1. Log into `ordergointernationalexpress@gmail.com` → Google Account → **Security** → enable **2-Step Verification**.
2. Go to **App Passwords** → create an app password for **Mail** (16 characters).

## 3. Deploy on Railway
1. Push the `ordergo` folder to a GitHub repository.
2. In [railway.app](https://railway.app), click **New Project → Deploy from GitHub repo**.
3. Open **Variables** and add everything from `.env.example`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `JWT_SECRET` (any long random string)
   - `ADMIN_ACCESS_KEY` (your secret password for `/admin` and `/agent`)
   - `GMAIL_USER=ordergointernationalexpress@gmail.com`
   - `GMAIL_APP_PASSWORD=<16-char-app-password>`
   - `SUPPORT_EMAIL=customersupportordergo@gmail.com`
   - `TELEGRAM_BOT_TOKEN=<your-bot-token>`
   - `TELEGRAM_CHAT_ID=<your-telegram-chat-or-group-id>`
   - `PUBLIC_BASE_URL=https://<your-railway-domain>.up.railway.app`
4. Generate a public domain in Railway (**Settings → Networking → Generate Domain**) and set `PUBLIC_BASE_URL` to it.
5. On boot, `server.js` automatically registers your Telegram webhook at `https://<your-domain>/api/telegram/webhook`.

## 4. Access Public Site vs. Admin / Agent Portal
- **Public Customer Site:** `https://<your-domain>/`
- **Admin / Agent Dispatch Portal:** `https://<your-domain>/admin` or `https://<your-domain>/agent`
