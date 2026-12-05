// Supabase Edge Function: send-verification
// Sends verification codes (e.g. EY263NM) from ordergointernationalexpress@gmail.com
// and verifies the submitted code to unlock customer chat & account features.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.14';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

function generateCode(length = 7): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { action, email, fullName, userId, code } = await req.json();

    if (!email) {
      return new Response(JSON.stringify({ error: 'Email is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (action === 'verify') {
      const normalized = (code || '').trim().toUpperCase();
      const { data: match, error } = await supabase
        .from('verification_codes')
        .select('*')
        .eq('email', email.toLowerCase())
        .eq('code', normalized)
        .eq('used', false)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !match) {
        return new Response(JSON.stringify({ verified: false, error: 'Invalid or expired verification code' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      await supabase.from('verification_codes').update({ used: true }).eq('id', match.id);
      await supabase.from('profiles').update({ verified: true }).eq('email', email.toLowerCase());

      return new Response(JSON.stringify({ verified: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Default action: send verification email from ordergointernationalexpress@gmail.com
    const verificationCode = generateCode(7); // e.g. EY263NM
    await supabase.from('verification_codes').insert({
      user_id: userId || null,
      email: email.toLowerCase(),
      code: verificationCode
    });

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: Deno.env.get('GMAIL_USER') || 'ordergointernationalexpress@gmail.com',
        pass: Deno.env.get('GMAIL_APP_PASSWORD')!
      }
    });

    await transporter.sendMail({
      from: '"OrderGO Int\'l Express" <ordergointernationalexpress@gmail.com>',
      to: email,
      subject: `Your OrderGO Verification Code: ${verificationCode}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;background:#140e24;color:#ffffff;border-radius:16px;">
          <h2 style="color:#f97316;margin-top:0;">OrderGO Int'l Express</h2>
          <p>Hi ${fullName || 'Customer'},</p>
          <p>Use the verification code below to activate your OrderGO account and unlock live customer support:</p>
          <div style="font-size:28px;font-weight:800;letter-spacing:4px;text-align:center;padding:16px;background:#241342;border:1px solid #f97316;border-radius:12px;color:#ffffff;margin:18px 0;">
            ${verificationCode}
          </div>
          <p style="font-size:12px;color:#cbd5e1;">This code expires in 15 minutes. Sent from ordergointernationalexpress@gmail.com.</p>
        </div>
      `
    });

    return new Response(JSON.stringify({ sent: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
