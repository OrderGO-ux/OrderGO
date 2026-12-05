-- OrderGO Int'l Express — Full Production Supabase Schema
-- Run this in Supabase Dashboard -> SQL Editor

create extension if not exists "pgcrypto";

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null unique,
  password_hash text not null,
  country text not null default 'United States',
  city text not null default 'Los Angeles',
  avatar_url text,
  verified boolean default false,
  role text default 'customer' check (role in ('customer', 'admin')),
  theme_preference text default 'auto',
  created_at timestamptz default now()
);

-- 2. Email Verification Codes (sent exclusively via Gmail, never exposed in API/UI)
create table if not exists public.verification_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code text not null,
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  used boolean default false,
  created_at timestamptz default now()
);

-- 3. Shipments (5-stage workflow + 7 dashboard sections + real map coordinates)
create table if not exists public.shipments (
  id text primary key, -- e.g. ORD-123456789
  owner_email text,
  status text not null check (status in (
    'Label Created',
    'Shipment Received',
    'In Transit',
    'Out for Delivery',
    'Delivered'
  )),
  step_index int not null default 0,
  from_country text not null,
  from_city text not null,
  from_address text not null,
  to_country text not null,
  to_city text not null,
  to_address text not null,
  current_country text,
  current_city text,
  current_address text,
  placed_date text not null,
  estimated_date text not null,
  weight text not null default '2.4 kg',
  dimensions text not null default '35 x 25 x 18 cm',
  service_type text not null default 'OrderGO Air Express',
  partner_name text not null default 'Michael Johnson',
  partner_phone text not null default '+1 (800) 555-0194',
  partner_avatar text,
  issue_note text,
  origin_lat double precision not null,
  origin_lng double precision not null,
  current_lat double precision not null,
  current_lng double precision not null,
  dest_lat double precision not null,
  dest_lng double precision not null,
  route_coords jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 4. Shipment Scan History
create table if not exists public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id text not null references public.shipments(id) on delete cascade,
  status text not null,
  location text not null,
  note text not null,
  event_time text not null,
  created_at timestamptz default now()
);

-- 5. Support Tickets (Telegram + customersupportordergo@gmail.com)
create table if not exists public.support_tickets (
  id text primary key,
  user_email text not null,
  user_name text not null,
  order_id text,
  telegram_message_id bigint,
  status text default 'open',
  created_at timestamptz default now()
);

-- 6. Support Messages
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null references public.support_tickets(id) on delete cascade,
  sender text not null check (sender in ('user', 'agent')),
  sender_label text not null,
  body text not null,
  created_at timestamptz default now()
);

alter publication supabase_realtime add table public.support_messages;
alter publication supabase_realtime add table public.shipments;

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all privileges on all tables in schema public to postgres, service_role;
grant all privileges on all sequences in schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, service_role;
