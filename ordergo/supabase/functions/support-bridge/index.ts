// Supabase Edge Function: support-bridge
// Requires signed-in user. Saves message to Supabase, notifies customersupportordergo@gmail.com,
// and forwards the message immediately to Telegram Support Bot.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.14';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Sign in required to chat with customer service' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { ticketId, orderId, message } = await req.json();
    const user = userData.user;
    const { data: profile } = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle();
    const userName = profile?.full_name || user.email?.split('@')[0] || 'OrderGO User';
    const userEmail = user.email!;

    const activeTicketId = ticketId || `TKT-${Math.floor(100000 + Math.random() * 900000)}`;

    // Upsert ticket
    const { data: existingTicket } = await admin
      .from('support_tickets')
      .select('*')
      .eq('id', activeTicketId)
      .maybeSingle();

    if (!existingTicket) {
      await admin.from('support_tickets').insert({
        id: activeTicketId,
        user_id: user.id,
        user_email: userEmail,
        user_name: userName,
        order_id: orderId || null
      });
    }

    // Save user message (Realtime immediately syncs UI)
    await admin.from('support_messages').insert({
      ticket_id: activeTicketId,
      sender: 'user',
      sender_label: userName,
      body: message
    });

    // 1) Forward to Telegram Bot
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    const chatId = Deno.env.get('TELEGRAM_CHAT_ID');
    if (botToken && chatId) {
      const tgText =
        `📦 *OrderGO Support Message*\n` +
        `Ticket: \`${activeTicketId}\`\n` +
        `Order: \`${orderId || 'General'}\`\n` +
        `From: ${userName} (${userEmail})\n\n` +
        `${message}\n\n` +
        `_Reply directly to this message to respond on web & Gmail._`;

      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: tgText,
          parse_mode: 'Markdown'
        })
      });
      const tgJson = await tgRes.json();
      if (tgJson?.result?.message_id) {
        await admin
          .from('support_tickets')
          .update({ telegram_message_id: tgJson.result.message_id })
          .eq('id', activeTicketId);
      }
    }

    // 2) Email notification to customersupportordergo@gmail.com
    const gmailPass = Deno.env.get('GMAIL_APP_PASSWORD');
    if (gmailPass) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: Deno.env.get('GMAIL_USER') || 'ordergointernationalexpress@gmail.com',
          pass: gmailPass
        }
      });

      await transporter.sendMail({
        from: '"OrderGO Web Desk" <ordergointernationalexpress@gmail.com>',
        to: 'customersupportordergo@gmail.com',
        replyTo: userEmail,
        subject: `[${activeTicketId}] Support Chat from ${userName} (${orderId || 'General'})`,
        html: `
          <p><strong>Ticket:</strong> ${activeTicketId}</p>
          <p><strong>Order ID:</strong> ${orderId || 'N/A'}</p>
          <p><strong>Customer:</strong> ${userName} (${userEmail})</p>
          <hr />
          <p>${message}</p>
        `
      });
    }

    return new Response(JSON.stringify({ ok: true, ticketId: activeTicketId }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
