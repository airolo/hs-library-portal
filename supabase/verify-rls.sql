-- =============================================================================
-- RLS verification script -- READ ONLY
-- =============================================================================
-- Confirms that the privilege-escalation fix from schema.sql is actually
-- installed in the target database. This script only reads system catalogs; it
-- creates nothing permanent and mutates no application data.
--
-- Usage: paste the whole script into the Supabase SQL editor and run it.
-- Every check reports PASS or FAIL. The script raises an exception at the end if
-- any check failed, so a green result is unambiguous.
--
-- NOTE: this script has not been executed against a live database. Treat a FAIL
-- as authoritative and a PASS as "the definition looks right" -- the behavioural
-- enforcement is proven by supabase/verify-rls.md, not by this file.
--
-- Background: the vulnerability was an UPDATE policy on public.profiles with no
-- WITH CHECK clause. PostgreSQL reuses the USING expression for value validation
-- in that case, and "auth.uid() = id" constrains only which row, never which
-- values -- so any signed-in student could set their own role to 'admin'.
--
-- The fix is a BEFORE trigger rather than a WITH CHECK clause, because a
-- WITH CHECK that reads public.profiles from a policy on public.profiles raises
-- "infinite recursion detected in policy". Checks 7 and 8 below are the
-- compensating control; if the trigger is missing, the hole is open.
-- =============================================================================

begin;

create temporary table rls_check (
  check_name text primary key,
  passed boolean not null,
  detail text not null
) on commit drop;

-- -----------------------------------------------------------------------------
-- Helper views over the catalogs
-- -----------------------------------------------------------------------------

-- SECURITY DEFINER + pinned search_path on the guard functions.
insert into rls_check (check_name, passed, detail)
select
  'fn: ' || p.proname || ' is SECURITY DEFINER',
  p.prosecdef,
  'security_definer=' || p.prosecdef
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_admin', 'guard_profile_role', 'guard_profile_insert');

-- A SECURITY DEFINER function with an unpinned search_path can be hijacked by a
-- caller who controls their session's search_path.
insert into rls_check (check_name, passed, detail)
select
  'fn: ' || p.proname || ' pins search_path',
  coalesce(
    exists (
      select 1
      from unnest(p.proconfig) as cfg
      where cfg like 'search\_path=%'
    ),
    false
  ),
  coalesce(
    (select string_agg(cfg, ', ') from unnest(p.proconfig) as cfg),
    'proconfig is NULL (no pinned search_path)'
  )
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_admin', 'guard_profile_role', 'guard_profile_insert');

-- The role-escalation guard must be a BEFORE ... FOR EACH ROW trigger, otherwise
-- it cannot inspect old.role vs new.role.
insert into rls_check (check_name, passed, detail)
select
  'trigger: ' || t.tgname || ' is BEFORE ' || (
    case (t.tgtype::int & 28)
      when 24 then 'UPDATE'
      when 20 then 'INSERT'
      when 28 then 'INSERT OR UPDATE'
      else 'unknown'
    end
  ) || ' FOR EACH ROW on public.profiles',
  t.tgisinternal = false
    and (t.tgtype::int & 1) = 1          -- BEFORE, not AFTER
    and (t.tgtype::int & 2) = 1,         -- FOR EACH ROW
  'internal=' || t.tgisinternal || ' tgtype=' || t.tgtype
from pg_trigger t
where t.tgname in ('trg_guard_profile_role', 'trg_guard_profile_insert')
  and exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.oid = t.tgrelid and n.nspname = 'public' and c.relname = 'profiles'
  );

-- Every trigger we depend on must actually be present.
insert into rls_check (check_name, passed, detail)
select
  'trigger: ' || expected.tgname || ' is installed',
  exists (
    select 1 from pg_trigger t where t.tgname = expected.tgname and t.tgisinternal = false
  ),
  case
    when exists (select 1 from pg_trigger t where t.tgname = expected.tgname and t.tgisinternal = false)
      then 'present'
    else 'MISSING -- role escalation is possible'
  end
from (values ('trg_guard_profile_role'), ('trg_guard_profile_insert')) as expected(tgname);

-- is_admin must not be callable by anon: it is SECURITY DEFINER, so an anon
-- caller could otherwise probe who is an admin.
insert into rls_check (check_name, passed, detail)
select
  'grant: anon cannot EXECUTE is_admin',
  not has_function_privilege('anon', 'public.is_admin(uuid)', 'EXECUTE'),
  'anon has execute=' || has_function_privilege('anon', 'public.is_admin(uuid)', 'EXECUTE')
where to_regprocedure('public.is_admin(uuid)') is not null;

insert into rls_check (check_name, passed, detail)
select
  'grant: authenticated can EXECUTE is_admin',
  has_function_privilege('authenticated', 'public.is_admin(uuid)', 'EXECUTE'),
  'authenticated has execute=' || has_function_privilege('authenticated', 'public.is_admin(uuid)', 'EXECUTE')
where to_regprocedure('public.is_admin(uuid)') is not null;

-- RLS must be enabled on every table the app reads or writes.
insert into rls_check (check_name, passed, detail)
select
  'rls: ' || c.relname || ' enabled',
  c.relrowsecurity,
  'relrowsecurity=' || c.relrowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'profiles', 'announcements', 'attendance_logs', 'research_repository',
    'resource_requests', 'library_resources', 'resource_borrow_transactions',
    'feedback_reports'
  );

-- An RLS-enabled table with no policy denies everything, which looks like a bug
-- in the UI rather than a security setting.
insert into rls_check (check_name, passed, detail)
select
  'rls: ' || c.relname || ' has at least one policy',
  exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  ),
  'policy count=' || (
    select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  )::text
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relrowsecurity
  and c.relname in (
    'profiles', 'announcements', 'attendance_logs', 'research_repository',
    'resource_requests', 'library_resources', 'resource_borrow_transactions',
    'feedback_reports'
  );

-- anon must hold no grants on application tables. The app only ever uses the
-- anon key; a stray grant would bypass RLS.
insert into rls_check (check_name, passed, detail)
select
  'grant: anon holds no privileges on public.' || c.relname,
  not (
    has_table_privilege('anon', c.oid, 'SELECT')
    or has_table_privilege('anon', c.oid, 'INSERT')
    or has_table_privilege('anon', c.oid, 'UPDATE')
    or has_table_privilege('anon', c.oid, 'DELETE')
  ),
  'anon select=' || has_table_privilege('anon', c.oid, 'SELECT')
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'profiles', 'announcements', 'attendance_logs', 'research_repository',
    'resource_requests', 'library_resources', 'resource_borrow_transactions',
    'feedback_reports'
  );

-- Each expected profiles policy must exist exactly once. Duplicate policy names
-- indicate a partially applied schema.sql.
insert into rls_check (check_name, passed, detail)
select
  'policy: "' || expected.policyname || '" present exactly once',
  count(p.policyname) = 1,
  'count=' || count(p.policyname)::text
from (values
  ('Users can read own profile'),
  ('Users can update own profile'),
  ('Profiles managed by admins'),
  ('Profiles deletable by admins'),
  ('Allow profile insert for authenticated')
) as expected(policyname)
left join pg_policies p
  on p.schemaname = 'public'
  and p.tablename = 'profiles'
  and p.policyname = expected.policyname
group by expected.policyname;

-- The admin role-management policy must carry a WITH CHECK. Without it, an admin
-- could change a role to a value the policy's USING clause would not re-admit.
insert into rls_check (check_name, passed, detail)
select
  'policy: "Profiles managed by admins" has a WITH CHECK',
  nullif(p.with_check, '') is not null,
  coalesce(nullif(p.with_check, ''), '(none)')
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'profiles'
  and p.policyname = 'Profiles managed by admins';

-- The year guard that backs the Excel import coercion.
insert into rls_check (check_name, passed, detail)
select
  'constraint: research_repository_year_check exists',
  exists (
    select 1 from pg_constraint
    where conname = 'research_repository_year_check'
      and conrelid = to_regclass('public.research_repository')
  ),
  case
    when exists (
      select 1 from pg_constraint
      where conname = 'research_repository_year_check'
        and conrelid = to_regclass('public.research_repository')
    ) then 'present'
    else 'MISSING -- out-of-range years are accepted'
  end;

-- The role CHECK constraint must be intact; the guard trigger relies on it.
insert into rls_check (check_name, passed, detail)
select
  'constraint: profiles role check allows only student/admin',
  exists (
    select 1 from pg_constraint
    where conrelid = to_regclass('public.profiles')
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%student%'
      and pg_get_constraintdef(oid) like '%admin%'
  ),
  coalesce((
    select string_agg(pg_get_constraintdef(oid), ' | ')
    from pg_constraint
    where conrelid = to_regclass('public.profiles') and contype = 'c'
  ), '(no check constraints found)');

-- -----------------------------------------------------------------------------
-- Report
-- -----------------------------------------------------------------------------

select
  case when passed then 'PASS' else 'FAIL' end as result,
  check_name,
  detail
from rls_check
order by passed, check_name;

do $$
declare
  failure_count integer;
  missing_count integer;
begin
  select count(*) into failure_count from rls_check where not passed;

  -- Guards against silently passing half the script, e.g. if the functions were
  -- renamed and every "function" check found no rows to evaluate.
  select count(*) into missing_count
  from rls_check
  where check_name like 'fn:%' or check_name like 'trigger:%';

  if missing_count < 6 then
    raise exception 'VERIFICATION INCOMPLETE: expected at least 6 function/trigger rows, found %. The public schema functions may not be installed.', missing_count;
  end if;

  if failure_count > 0 then
    raise exception 'VERIFICATION FAILED: % of % checks failed. See the result table above.', failure_count, (select count(*) from rls_check);
  end if;
end;
$$;

rollback;
