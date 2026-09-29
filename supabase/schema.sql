create extension if not exists "uuid-ossp";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('student', 'admin')),
  program text,
  created_at timestamptz not null default now()
);

alter table public.profiles
drop column if exists first_name,
drop column if exists last_name,
drop column if exists year_level;

create table if not exists public.announcements (
  id uuid primary key default uuid_generate_v4(),
  title text not null,
  content text not null,
  event_date date,
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_logs (
  id uuid primary key default uuid_generate_v4(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  time_in timestamptz,
  time_out timestamptz,
  source text not null default 'manual' check (source in ('manual', 'qr')),
  created_at timestamptz not null default now(),
  unique (student_id, date)
);

create table if not exists public.research_repository (
  id uuid primary key default uuid_generate_v4(),
  title text not null,
  abstract text not null,
  thesis_category text not null default 'Undergraduate Nursing Thesis' check (thesis_category in ('Undergraduate Nursing Thesis', 'Master of Arts in Nursing Thesis', 'Dissertation')),
  location text not null default 'Unassigned shelf',
  program text not null,
  year int not null,
  keywords text[] not null default '{}',
  author text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  file_url text,
  created_at timestamptz not null default now()
);

alter table public.research_repository
add column if not exists location text not null default 'Unassigned shelf';

alter table public.research_repository
add column if not exists thesis_category text not null default 'Undergraduate Nursing Thesis';

update public.research_repository
set thesis_category = 'Undergraduate Nursing Thesis'
where thesis_category is null
  or thesis_category = 'Undergrad Theses'
  or thesis_category = 'Man Theses (Masters)';

alter table public.research_repository
add constraint research_repository_thesis_category_check
check (thesis_category in ('Undergraduate Nursing Thesis', 'Master of Arts in Nursing Thesis', 'Dissertation'));

-- Excel auto-formats a "Year" column as dates, and a loose int accepted the
-- result (e.g. 1/15/20 -> 11520). Reject out-of-range years at the database.
alter table public.research_repository
  drop constraint if exists research_repository_year_check;

alter table public.research_repository
  add constraint research_repository_year_check
  check (year between 1900 and 2100);

create table if not exists public.resource_requests (
  id uuid primary key default uuid_generate_v4(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  resource_type text not null,
  details text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'fulfilled')),
  admin_notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.library_resources (
  id uuid primary key default uuid_generate_v4(),
  title text not null,
  resource_type text not null check (resource_type in ('book', 'journal')),
  author text not null,
  call_number text,
  copyright text,
  description text,
  total_copies int not null check (total_copies >= 1),
  available_copies int not null check (available_copies >= 0 and available_copies <= total_copies),
  created_at timestamptz not null default now()
);

alter table public.library_resources
add column if not exists call_number text;

alter table public.library_resources
add column if not exists copyright text;

alter table public.library_resources
drop column if exists location,
drop column if exists publisher,
drop column if exists publication_year,
drop column if exists identifier_code,
drop column if exists category;

create table if not exists public.resource_borrow_transactions (
  id uuid primary key default uuid_generate_v4(),
  resource_id uuid not null references public.library_resources(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  borrowed_at timestamptz not null default now(),
  due_at timestamptz,
  returned_at timestamptz,
  status text not null default 'borrowed' check (status in ('borrowed', 'returned', 'overdue')),
  created_at timestamptz not null default now()
);

-- NOTE: the legacy room_reservations / discussion_rooms tables were removed by an
-- earlier migration. They are intentionally NOT dropped here -- this file is the
-- fresh-install script, and a stray `drop table ... cascade` in it is destructive
-- if it is ever re-run against a live database. See README -> "Applying updates".

create table if not exists public.feedback_reports (
  id uuid primary key default uuid_generate_v4(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('book_request', 'journal_access', 'repository_issue', 'general_feedback', 'bug_report')),
  description text not null,
  status text not null default 'new' check (status in ('new', 'in_review', 'resolved', 'closed')),
  admin_response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.feedback_reports
drop column if exists subject,
drop column if exists priority;

create index if not exists idx_research_program_year on public.research_repository(program, year);
create index if not exists idx_research_keywords on public.research_repository using gin (keywords);
create index if not exists idx_attendance_student_date on public.attendance_logs(student_id, date desc);
create index if not exists idx_feedback_student_status on public.feedback_reports(student_id, status, created_at desc);
create index if not exists idx_library_resources_search on public.library_resources(title, author, copyright, call_number);
create index if not exists idx_borrow_tx_student_status on public.resource_borrow_transactions(student_id, status);

alter table public.profiles enable row level security;
alter table public.announcements enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.research_repository enable row level security;
alter table public.resource_requests enable row level security;
alter table public.library_resources enable row level security;
alter table public.resource_borrow_transactions enable row level security;
alter table public.feedback_reports enable row level security;

-- SECURITY DEFINER so the role lookup bypasses the profiles RLS policies below.
-- Without it, is_admin() would recurse into the very policies that call it.
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p where p.id = uid and p.role = 'admin'
  );
$$;

revoke execute on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to authenticated;

-- RLS UPDATE policies cannot constrain column values without recursing into
-- profiles (a WITH CHECK that reads profiles triggers "infinite recursion
-- detected in policy"). So role changes are guarded by a BEFORE trigger
-- instead: only an authenticated admin may change the role column.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin(auth.uid()) then
    raise exception 'Only administrators can change profile roles'
      using errcode = '42501';
  end if;

  if auth.uid() is not distinct from new.id and new.email is distinct from old.email then
    raise exception 'Only administrators can change profile emails'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A self-service signup must never be able to mint an admin row.
  if not public.is_admin(auth.uid()) then
    new.role := 'student';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before update on public.profiles
  for each row
  execute function public.guard_profile_role();

drop trigger if exists trg_guard_profile_insert on public.profiles;
create trigger trg_guard_profile_insert
  before insert on public.profiles
  for each row
  execute function public.guard_profile_insert();

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles
for select
to authenticated
using (auth.uid() = id or public.is_admin(auth.uid()));

-- Row visibility only. Column-level constraints (role, email) are enforced by
-- the trg_guard_profile_role trigger above, because a WITH CHECK here cannot
-- reference public.profiles without recursing into this same policy.
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles
for update
to authenticated
using (auth.uid() = id);

drop policy if exists "Profiles managed by admins" on public.profiles;
create policy "Profiles managed by admins"
on public.profiles
for update
to authenticated
using (public.is_admin(auth.uid()))
with check (public.is_admin(auth.uid()));

drop policy if exists "Profiles deletable by admins" on public.profiles;
create policy "Profiles deletable by admins"
on public.profiles
for delete
to authenticated
using (public.is_admin(auth.uid()));

-- Insert is restricted to the caller's own row; trg_guard_profile_insert
-- forces role to 'student' for anyone who is not already an admin.
drop policy if exists "Allow profile insert for authenticated" on public.profiles;
create policy "Allow profile insert for authenticated"
on public.profiles
for insert
to authenticated
with check (auth.uid() = id);

drop policy if exists "Announcements readable by authenticated users" on public.announcements;
create policy "Announcements readable by authenticated users"
on public.announcements
for select
to authenticated
using (true);

drop policy if exists "Announcements managed by admins" on public.announcements;
create policy "Announcements managed by admins"
on public.announcements
for all
to authenticated
using (public.is_admin(auth.uid()))
with check (public.is_admin(auth.uid()));

drop policy if exists "Students can read own attendance" on public.attendance_logs;
create policy "Students can read own attendance"
on public.attendance_logs
for select
to authenticated
using (student_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "Students can write own attendance" on public.attendance_logs;
create policy "Students can write own attendance"
on public.attendance_logs
for insert
to authenticated
with check (student_id = auth.uid());

drop policy if exists "Students can update own attendance" on public.attendance_logs;
create policy "Students can update own attendance"
on public.attendance_logs
for update
to authenticated
using (student_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "Research readable by authenticated" on public.research_repository;
create policy "Research readable by authenticated"
on public.research_repository
for select
to authenticated
using (status = 'approved' or public.is_admin(auth.uid()));

drop policy if exists "Research managed by admins" on public.research_repository;
create policy "Research managed by admins"
on public.research_repository
for all
to authenticated
using (public.is_admin(auth.uid()))
with check (public.is_admin(auth.uid()));

drop policy if exists "Students can read own requests" on public.resource_requests;
create policy "Students can read own requests"
on public.resource_requests
for select
to authenticated
using (student_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "Students can create own requests" on public.resource_requests;
create policy "Students can create own requests"
on public.resource_requests
for insert
to authenticated
with check (student_id = auth.uid());

drop policy if exists "Requests update by admins" on public.resource_requests;
create policy "Requests update by admins"
on public.resource_requests
for update
to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists "Requests delete by admins" on public.resource_requests;
create policy "Requests delete by admins"
on public.resource_requests
for delete
to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists "Library resources readable by authenticated" on public.library_resources;
create policy "Library resources readable by authenticated"
on public.library_resources
for select
to authenticated
using (true);

drop policy if exists "Library resources managed by admins" on public.library_resources;
create policy "Library resources managed by admins"
on public.library_resources
for all
to authenticated
using (public.is_admin(auth.uid()))
with check (public.is_admin(auth.uid()));

drop policy if exists "Students read own borrow history" on public.resource_borrow_transactions;
create policy "Students read own borrow history"
on public.resource_borrow_transactions
for select
to authenticated
using (student_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "Students create own borrow entries" on public.resource_borrow_transactions;
create policy "Students create own borrow entries"
on public.resource_borrow_transactions
for insert
to authenticated
with check (student_id = auth.uid());

drop policy if exists "Borrow entries managed by admins" on public.resource_borrow_transactions;
create policy "Borrow entries managed by admins"
on public.resource_borrow_transactions
for update
to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists "Students can read own feedback reports" on public.feedback_reports;
create policy "Students can read own feedback reports"
on public.feedback_reports
for select
to authenticated
using (student_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists "Students can insert own feedback reports" on public.feedback_reports;
create policy "Students can insert own feedback reports"
on public.feedback_reports
for insert
to authenticated
with check (student_id = auth.uid());

drop policy if exists "Feedback reports managed by admins" on public.feedback_reports;
create policy "Feedback reports managed by admins"
on public.feedback_reports
for update
to authenticated
using (public.is_admin(auth.uid()));

drop policy if exists "Feedback reports deletable by admins" on public.feedback_reports;
create policy "Feedback reports deletable by admins"
on public.feedback_reports
for delete
to authenticated
using (public.is_admin(auth.uid()));

insert into public.library_resources(
  title,
  resource_type,
  author,
  call_number,
  copyright,
  description,
  total_copies,
  available_copies
)
values
  (
    'Robbins and Cotran Pathologic Basis of Disease',
    'book',
    'Kumar, Abbas, Aster',
    'QZ 4 R635 2020',
    '2020',
    'Core pathology textbook used in medicine training.',
    6,
    6
  ),
  (
    'Harrison''s Principles of Internal Medicine',
    'book',
    'Jameson et al.',
    'WB 115 H322 2022',
    '2022',
    'Comprehensive internal medicine reference.',
    5,
    4
  ),
  (
    'The Lancet',
    'journal',
    'The Lancet Editorial Team',
    'PER W1 LA787',
    '2026',
    'Peer-reviewed weekly medical journal.',
    12,
    12
  )
on conflict do nothing;
