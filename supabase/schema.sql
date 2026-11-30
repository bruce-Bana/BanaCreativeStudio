-- Bana Creative Studio database reference
-- Project: eqmghqnaqyswxymzzxwi
-- This describes the final schema deployed in Supabase. Apply once to a new empty Supabase project.

create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  company text not null default '',
  avatar_url text not null default '',
  role text not null default 'client' check (role in ('client','staff','admin','owner','designer','developer','finance')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.services (
  id uuid primary key default gen_random_uuid(), title text not null, slug text not null unique,
  category text not null default 'Creative', description text not null default '', details text not null default '',
  price_label text not null default 'Request a quote', active boolean not null default true,
  sort_order integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.portfolio_items (
  id uuid primary key default gen_random_uuid(), title text not null, slug text not null unique,
  category text not null default 'Brand & Design', summary text not null default '', description text not null default '',
  cover_image_url text not null default '', project_url text not null default '',
  published boolean not null default false, featured boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.journal_posts (
  id uuid primary key default gen_random_uuid(), title text not null, slug text not null unique,
  excerpt text not null default '', body text not null default '', cover_image_url text not null default '',
  published boolean not null default false, published_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.leads (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null,
  name text not null, email text not null, phone text not null default '', service text not null default '',
  budget text not null default '', message text not null,
  status text not null default 'New' check (status in ('New','Contacted','Proposal Sent','Converted','Lost')),
  internal_notes text not null default '', created_at timestamptz not null default now()
);
create table public.client_projects (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references auth.users(id) on delete cascade,
  title text not null, service text not null default '', description text not null default '',
  status text not null default 'Inquiry Received', progress integer not null default 0 check (progress between 0 and 100),
  budget numeric(14,2) not null default 0, currency text not null default 'UGX', due_date date,
  manager_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.project_messages (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.client_projects(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000), created_at timestamptz not null default now()
);
create table public.invoices (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.client_projects(id) on delete set null, invoice_number text not null unique,
  description text not null default '', amount numeric(14,2) not null default 0 check (amount >= 0),
  paid numeric(14,2) not null default 0 check (paid >= 0 and paid <= amount), currency text not null default 'UGX',
  due_date date, status text not null default 'Unpaid' check (status in ('Unpaid','Partially Paid','Paid','Overdue','Cancelled')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(), title text not null, category text not null default 'General',
  amount numeric(14,2) not null default 0 check (amount >= 0), currency text not null default 'UGX',
  expense_date date not null default current_date, notes text not null default '', created_at timestamptz not null default now()
);
create table public.site_settings (
  key text primary key, value text not null default '', is_public boolean not null default false, updated_at timestamptz not null default now()
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references auth.users(id) on delete set null,
  action text not null, entity text not null default '', entity_id uuid, created_at timestamptz not null default now()
);

create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;
create or replace function private.has_staff_role()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid())
  and p.role in ('staff','admin','owner','designer','developer','finance')); $$;
grant execute on function private.has_staff_role() to anon, authenticated;
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles (id,full_name) values
    (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name',''), split_part(coalesce(new.email,''),'@',1)))
  on conflict (id) do nothing;
  return new;
end; $$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure private.handle_new_user();
create trigger profiles_set_updated_at before update on public.profiles for each row execute procedure private.set_updated_at();
create trigger services_set_updated_at before update on public.services for each row execute procedure private.set_updated_at();
create trigger portfolio_set_updated_at before update on public.portfolio_items for each row execute procedure private.set_updated_at();
create trigger journal_set_updated_at before update on public.journal_posts for each row execute procedure private.set_updated_at();
create trigger projects_set_updated_at before update on public.client_projects for each row execute procedure private.set_updated_at();
create trigger invoices_set_updated_at before update on public.invoices for each row execute procedure private.set_updated_at();
create trigger settings_set_updated_at before update on public.site_settings for each row execute procedure private.set_updated_at();

alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.portfolio_items enable row level security;
alter table public.journal_posts enable row level security;
alter table public.leads enable row level security;
alter table public.client_projects enable row level security;
alter table public.project_messages enable row level security;
alter table public.invoices enable row level security;
alter table public.expenses enable row level security;
alter table public.site_settings enable row level security;
alter table public.activity_logs enable row level security;

revoke all on public.profiles,public.services,public.portfolio_items,public.journal_posts,public.leads,
  public.client_projects,public.project_messages,public.invoices,public.expenses,public.site_settings,public.activity_logs
from anon, authenticated;
grant select on public.profiles to authenticated;
grant update(full_name,phone,company,avatar_url) on public.profiles to authenticated;
grant select on public.services,public.portfolio_items,public.journal_posts to anon,authenticated;
grant insert,update,delete on public.services,public.portfolio_items,public.journal_posts to authenticated;
grant insert on public.leads to anon,authenticated;
grant select,update on public.leads to authenticated;
grant select on public.client_projects to authenticated;
grant insert(client_id,title,service,description,budget,currency) on public.client_projects to authenticated;
grant update,delete on public.client_projects to authenticated;
grant select,insert on public.project_messages to authenticated;
grant select on public.invoices to authenticated;
grant insert,update,delete on public.invoices to authenticated;
grant select,insert,update,delete on public.expenses to authenticated;
grant select on public.site_settings to anon,authenticated;
grant insert,update,delete on public.site_settings to authenticated;
grant select,insert on public.activity_logs to authenticated;

create policy profiles_read_self_or_staff on public.profiles for select to authenticated using (id=(select auth.uid()) or private.has_staff_role());
create policy profiles_update_self on public.profiles for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));
create policy services_read_active on public.services for select to anon,authenticated using (active or private.has_staff_role());
create policy services_staff_insert on public.services for insert to authenticated with check (private.has_staff_role());
create policy services_staff_update on public.services for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy services_staff_delete on public.services for delete to authenticated using (private.has_staff_role());
create policy portfolio_read_published on public.portfolio_items for select to anon,authenticated using (published or private.has_staff_role());
create policy portfolio_staff_insert on public.portfolio_items for insert to authenticated with check (private.has_staff_role());
create policy portfolio_staff_update on public.portfolio_items for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy portfolio_staff_delete on public.portfolio_items for delete to authenticated using (private.has_staff_role());
create policy journal_read_published on public.journal_posts for select to anon,authenticated using (published or private.has_staff_role());
create policy journal_staff_insert on public.journal_posts for insert to authenticated with check (private.has_staff_role());
create policy journal_staff_update on public.journal_posts for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy journal_staff_delete on public.journal_posts for delete to authenticated using (private.has_staff_role());
create policy leads_public_insert on public.leads for insert to anon,authenticated with check (user_id is null or user_id=(select auth.uid()));
create policy leads_staff_read on public.leads for select to authenticated using (private.has_staff_role());
create policy leads_staff_update on public.leads for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy projects_client_read_or_staff on public.client_projects for select to authenticated using (client_id=(select auth.uid()) or private.has_staff_role());
create policy projects_insert_client_or_staff on public.client_projects for insert to authenticated with check (
  private.has_staff_role() or (client_id=(select auth.uid()) and status='Inquiry Received' and progress=0 and manager_id is null));
create policy projects_staff_update on public.client_projects for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy projects_staff_delete on public.client_projects for delete to authenticated using (private.has_staff_role());
create policy messages_read_project_member on public.project_messages for select to authenticated using (
  private.has_staff_role() or exists (select 1 from public.client_projects p where p.id=project_id and p.client_id=(select auth.uid())));
create policy messages_send_project_member on public.project_messages for insert to authenticated with check (
  sender_id=(select auth.uid()) and (private.has_staff_role() or exists (select 1 from public.client_projects p where p.id=project_id and p.client_id=(select auth.uid()))));
create policy invoices_read_owner_or_staff on public.invoices for select to authenticated using (client_id=(select auth.uid()) or private.has_staff_role());
create policy invoices_staff_insert on public.invoices for insert to authenticated with check (private.has_staff_role());
create policy invoices_staff_update on public.invoices for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy invoices_staff_delete on public.invoices for delete to authenticated using (private.has_staff_role());
create policy expenses_staff_select on public.expenses for select to authenticated using (private.has_staff_role());
create policy expenses_staff_insert on public.expenses for insert to authenticated with check (private.has_staff_role());
create policy expenses_staff_update on public.expenses for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy expenses_staff_delete on public.expenses for delete to authenticated using (private.has_staff_role());
create policy settings_read_public on public.site_settings for select to anon,authenticated using (is_public or private.has_staff_role());
create policy settings_staff_insert on public.site_settings for insert to authenticated with check (private.has_staff_role());
create policy settings_staff_update on public.site_settings for update to authenticated using (private.has_staff_role()) with check (private.has_staff_role());
create policy settings_staff_delete on public.site_settings for delete to authenticated using (private.has_staff_role());
create policy activity_staff_select on public.activity_logs for select to authenticated using (private.has_staff_role());
create policy activity_staff_insert on public.activity_logs for insert to authenticated with check (private.has_staff_role());

insert into public.services(title,slug,category,description,details,price_label,sort_order) values
('Brand identity','brand-identity','Branding','Strategy, logo systems and brand guidelines.','Build a consistent identity with positioning, visual direction, logo suite, typography and practical brand guidelines.','Request a quote',1),
('Web design & development','web-design-development','Digital','Responsive websites, portals and online stores.','Plan, design and build fast responsive digital experiences that are easy to use and maintain.','Request a quote',2),
('Video production','video-production','Content','Concept, filming, editing and motion graphics.','From creative direction through filming, editing, sound and delivery for the platforms you use.','Request a quote',3),
('Social media','social-media','Marketing','Content planning, design and account management.','Consistent content systems, campaign creative and channel planning built around your brand.','Monthly packages',4),
('Graphic design','graphic-design','Design','Campaigns, print, advertising and everyday design.','Clear, compelling visual communication for launches, campaigns, print and digital use.','Request a quote',5),
('Digital marketing','digital-marketing','Marketing','Practical campaigns that connect brands with customers.','Audience research, campaign planning, creative testing and performance reviews.','Request a quote',6)
on conflict (slug) do nothing;

insert into public.site_settings(key,value,is_public) values
('studio_name','Bana Creative Studio',true),('tagline','Ideas made visible. Brands made memorable.',true),
('contact_email','hello@banacreative.com',true),('contact_phone','',true),('whatsapp_number','',true),
('location','Kampala, Uganda',true),('currency','UGX',true) on conflict (key) do nothing;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('bana-studio-assets','bana-studio-assets',true,10485760,array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do nothing;
create policy studio_assets_public_read on storage.objects for select to anon,authenticated using (bucket_id='bana-studio-assets');
create policy studio_assets_staff_insert on storage.objects for insert to authenticated with check (bucket_id='bana-studio-assets' and private.has_staff_role());
create policy studio_assets_staff_update on storage.objects for update to authenticated using (bucket_id='bana-studio-assets' and private.has_staff_role()) with check (bucket_id='bana-studio-assets' and private.has_staff_role());
create policy studio_assets_staff_delete on storage.objects for delete to authenticated using (bucket_id='bana-studio-assets' and private.has_staff_role());
