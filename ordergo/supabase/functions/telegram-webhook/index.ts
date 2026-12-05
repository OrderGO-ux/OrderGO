// Supabase Edge Function: telegram-webhook
// Receives support agent replies from Telegram, pushes them to Supabase Realtime (web chat),
// and emails the user's Gmail with sender name + full message content.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.14';

Deno.serve(async req => {
  try {
    const update = await req.json();
    const msg = update?.message;
    if (!msg || !msg.text) {
      return new Response('ok');
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const agentName = msg.from?.first_name ? `OrderGO Support (${msg.from.first_name})` : 'OrderGO Customer Support';
    let ticket = null;
    let replyBody = msg.text.trim();

    // Match either direct Telegram Reply-To OR `/reply TKT-123456 message`
    if (msg.reply_to_message?.message_id) {
      const { data } = await admin
        .from('support_tickets')
        .select('*')
        .eq('telegram_message_id', msg.reply_to_message.message_id)
        .maybeSingle();
      ticket = data;
    } else if (replyBody.startsWith('/reply ')) {
      const parts = replyBody.split(' ');
      const targetTicketId = parts[1];
      replyBody = parts.slice(2).join(' ').trim();
      const { data } = await admin
        .from('support_tickets')
        .select('*')
        .eq('id', targetTicketId)
        .maybeSingle();
      ticket = data;
    }

    if (!ticket || !replyBody) {
      return new Response('ok');
    }

    // 1) Push to Supabase Realtime so user's web chat updates instantaneously
    await admin.from('support_messages').insert({
      ticket_id: ticket.id,
      sender: 'agent',
      sender_label: agentName,
      body: replyBody
    });

    // 2) Notify user on Gmail with sender & full message content
    const gmailPass = Deno.env.get('GMAIL_APP_PASSWORD');
    if (gmailPass && ticket.user_email) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: Deno.env.get('GMAIL_USER') || 'ordergointernationalexpress@gmail.com',
          pass: gmailPass
        }
      });

      await transporter.sendMail({
        from: '"OrderGO Customer Support" <ordergointernationalexpress@gmail.com>',
        replyTo: 'customersupportordergo@gmail.com',
        to: ticket.user_email,
        subject: `New Reply from ${agentName} • Ticket ${ticket.id}`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;padding:24px;background:#140e24;color:#ffffff;border-radius:16px;">
            <h2 style="color:#f97316;margin-top:0;">OrderGO Customer Support</h2>
            <p><strong>Message from:</strong> ${agentName}</p>
            <p><strong>Order / Ticket:</strong> ${ticket.order_id || 'General'} (${ticket.id})</p>
            <div style="padding:14px 16px;background:#241342;border-left:4px solid #f97316;border-radius:8px;margin:16px 0;color:#f8fafc;">
              ${replyBody}
            </div>
            <p style="font-size:12px;color:#cbd5e1;">You can also view and continue this conversation live inside your OrderGO web account.</p>
          </div>
        `
      });
    }

    return new Response('ok');
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
