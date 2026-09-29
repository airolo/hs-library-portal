# Verifying the RLS fix

The `profiles.role` policy change in `schema.sql` closes a privilege-escalation
hole: an `UPDATE` policy with no `WITH CHECK` clause reuses its `USING`
expression for value validation, and `auth.uid() = id` constrains only *which
row*, never *which values*. Any signed-in student could therefore run

```js
supabase.from('profiles').update({ role: 'admin' }).eq('id', myUserId)
```

and unlock every admin policy in the file.

The fix is a `BEFORE` trigger (`trg_guard_profile_role`) rather than a `WITH CHECK`
clause, because a `WITH CHECK` that reads `public.profiles` from a policy on
`public.profiles` raises *"infinite recursion detected in policy"*.

**This fix was written by reading PostgreSQL's documented semantics. It has not
been executed against a live database.** These steps are how you confirm it.

---

## 0. Rollback, if you need it

The failure mode this guards against is the trigger being *too* strict: if it
blocks role changes it shouldn't, admins lose the ability to change roles —
through the same policy, so there is no UI recovery path. If that happens, run
this in the SQL editor (the editor runs as a superuser and bypasses RLS, so it
works even when the app is locked out):

```sql
drop trigger if exists trg_guard_profile_role on public.profiles;
```

The INSERT guard is independent and can be removed the same way:

```sql
drop trigger if exists trg_guard_profile_insert on public.profiles;
```

Removing the triggers restores the old (vulnerable) behaviour, so only do this to
regain access, then fix the function and re-run `schema.sql`.

---

## 1. Confirm the definitions are installed

Run [`verify-rls.sql`](verify-rls.sql) in the Supabase SQL editor. It is read-only
and rolls back at the end.

Expect a `PASS` for every row and:

```
VERIFICATION FAILED
```

*or* a success message. A `FAIL` on `trigger: trg_guard_profile_role is installed`
means the hole is open — re-run `schema.sql`.

## 2. Create two throwaway accounts

In Supabase → Authentication → Users:

- **Student** — create with email + password, email confirmed.
- **Admin** — create the same way.

Note both UUIDs.

## 3. Promote the student (as the admin account)

Give the student account the `admin` role so you can test the admin path too:

```sql
update public.profiles
set role = 'admin'
where email = 'the-admin-address@example.com';
```

If that fails, the `profiles` row may not exist yet — sign in through the app once
first so `AuthContext` creates it.

## 4. Run the behavioural checks

Sign in as each account **in the browser** (so the session carries that user's
JWT), and paste the snippet into the browser console with `supabase` exposed, or
use the app's own pages. The cleanest route is a small temporary route or simply
the devtools console after `window.supabase` is available; alternatively use the
Supabase dashboard's SQL editor with a
[PostgREST](https://supabase.com/dashboard/project/_/api) request.

The essential assertions:

| # | As | Action | Expected |
|---|-----|--------|----------|
| 1 | Student | `update({ role: 'admin' })` own row | **rejected**, `42501` |
| 2 | Student | `update({ full_name: 'New Name' })` own row | **succeeds** |
| 3 | Student | `insert({ id: own, email, full_name, role: 'admin' })` | row saved with `role = 'student'` |
| 4 | Admin | `update({ role: 'admin' })` the student's row | **succeeds** |
| 5 | Admin | `update({ role: 'student' })` the same row (demote back) | **succeeds** |
| 6 | Anyone | sign up a brand new account | profile created with `role = 'student'` |

**Checks 1 and 2 are the pair that matters.** Check 1 alone would also pass if the
table were simply locked down for everyone; check 2 proves students can still
update their own profile. Check 5 proves an admin can undo a promotion — the
original bug report was that promoting someone made them unmanageable.

Check 3 only applies if the student has no `profiles` row yet (the insert
policies and the insert trigger both apply). If the row already exists, delete it
first:

```sql
delete from public.profiles where email = 'the-student-address@example.com';
```

## 5. Confirm RLS is actually holding for data, not just roles

As the student, try to read another student's data. All of these should return an
empty result or an error, never rows:

```js
await supabase.from('resource_requests').select('*')            // others' suggestions
await supabase.from('feedback_reports').select('*')             // others' reports
await supabase.from('research_repository').select('*')          // only approved
await supabase.from('profiles').select('*')                     // only own row
```

Then try to write as the student and confirm each is rejected:

```js
await supabase.from('announcements').insert({ title: 'x', content: 'y' })
await supabase.from('resource_requests').update({ status: 'approved' }).eq('id', 'any-id')
```

## 6. Clean up

Delete the two throwaway accounts from Supabase → Authentication → Users, and
revert any role changes:

```sql
update public.profiles set role = 'student' where email = 'the-admin-address@example.com';
```

---

## If a check fails

1. Re-run `verify-rls.sql` and read the `detail` column on the failing row.
2. If a trigger check fails, re-run `schema.sql` in full — it drops and recreates
   every policy, so it is safe to re-run.
3. If the trigger is present but check 2 fails (students cannot update their own
   name), the trigger is over-matching. Roll back with step 0 and report it.
4. If check 1 *passes* — meaning escalation succeeded — do not deploy. Roll back
   with step 0 and re-open the investigation.
