# OrderGO Supabase + Gmail + Telegram Backend Setup

Yes — **Supabase** handles the database, user auth, verification codes, real-time web chat, Gmail email alerts, and Telegram support replies cleanly in one place.

## 1. Create Supabase Project & Run Schema
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and click **Run**.

## 2. Configure Gmail & Telegram Secrets
1. Enable 2-Step Verification on **`ordergointernationalexpress@gmail.com`** and create a **Gmail App Password** (16 characters).
2. Create a Telegram Bot via **@BotFather** to get your `TELEGRAM_BOT_TOKEN`, and get your support group/personal `TELEGRAM_CHAT_ID`.
3. In your terminal with the Supabase CLI (`npx supabase login`):

```bash
npx supabase secrets set \
  GMAIL_USER=ordergointernationalexpress@gmail.com \
  GMAIL_APP_PASSWORD=your_16_char_app_password \
  TELEGRAM_BOT_TOKEN=your_telegram_bot_token \
  TELEGRAM_CHAT_ID=your_telegram_chat_id
```

## 3. Deploy Edge Functions
```bash
npx supabase functions deploy send-verification --no-verify-jwt
npx supabase functions deploy support-bridge
npx supabase functions deploy telegram-webhook --no-verify-jwt
```

## 4. Connect Telegram Webhook
Run once in your browser or `curl` (replace `<PROJECT_REF>` and `<TELEGRAM_BOT_TOKEN>`):
```text
https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://<PROJECT_REF>.supabase.co/functions/v1/telegram-webhook
```

## 5. Connect Frontend (`config.js`)
Paste your **Project URL** and **anon public key** into `config.js`. Once set:
- New signups receive an alphanumeric verification code (e.g. `EY263NM`) from **`ordergointernationalexpress@gmail.com`**.
- Signed-in & verified users can chat with Customer Support; messages route to **`customersupportordergo@gmail.com`** and **Telegram**.
- Any reply you send in **Telegram** pushes **instantly** to the user's live web chat via **Supabase Realtime** and sends a Gmail notification with sender & content.
