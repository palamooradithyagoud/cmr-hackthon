-- Run this SQL in your Supabase Dashboard -> SQL Editor

-- 1. Profiles table (linked to Supabase auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('user', 'business')),
  full_name text not null,
  organization_name text,
  phone text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Profiles are viewable by authenticated users"
  on public.profiles for select
  to authenticated
  using (true);

create policy "Users can insert their own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id);

-- 2. Sell Items table (Auctions & Direct Sale)
create table if not exists public.sell_items (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null,
  category text not null default 'General',
  image_url text not null,
  base_price numeric(12, 2) not null check (base_price > 0),
  current_highest_bid numeric(12, 2),
  highest_bidder_id uuid references public.profiles(id) on delete set null,
  bid_count integer not null default 0,
  status text not null default 'auction' check (status in ('auction', 'sold', 'direct_sale', 'cancelled')),
  auction_ends_at timestamptz not null default (now() + interval '24 hours'),
  sold_at timestamptz,
  whatsapp_notified boolean not null default false,
  created_at timestamptz not null default now()
);

-- Ensure existing tables also have the column and service_role access for backend + n8n:
alter table public.sell_items
  add column if not exists whatsapp_notified boolean not null default false;

grant select, insert, update on public.sell_items to service_role;
grant select on public.profiles to service_role;

create index if not exists idx_sell_items_seller on public.sell_items(seller_id);
create index if not exists idx_sell_items_status on public.sell_items(status);
create index if not exists idx_sell_items_auction_ends on public.sell_items(auction_ends_at);

alter table public.sell_items enable row level security;

create policy "Sell items are viewable by everyone"
  on public.sell_items for select
  using (true);

create policy "Authenticated users can create sell items"
  on public.sell_items for insert
  to authenticated
  with check (auth.uid() = seller_id);

create policy "Sellers can update their own items"
  on public.sell_items for update
  to authenticated
  using (auth.uid() = seller_id);

-- 3. Bids table
create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.sell_items(id) on delete cascade,
  bidder_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_bids_item on public.bids(item_id);
create index if not exists idx_bids_bidder on public.bids(bidder_id);

alter table public.bids enable row level security;

create policy "Bids are viewable by authenticated users"
  on public.bids for select
  to authenticated
  using (true);

create policy "Authenticated users can place bids"
  on public.bids for insert
  to authenticated
  with check (auth.uid() = bidder_id);

-- 4. Storage bucket for item images
insert into storage.buckets (id, name, public)
values ('item-images', 'item-images', true)
on conflict (id) do nothing;

create policy "Public read access for item-images"
  on storage.objects for select
  using (bucket_id = 'item-images');

create policy "Authenticated users can upload item-images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'item-images');
