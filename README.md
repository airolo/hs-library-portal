# Health Sciences Library Portal

Full-stack Health Sciences Library portal built with React + TypeScript, Vite, and Supabase (Auth + PostgreSQL + RLS). The app provides role-based student and admin workflows for browsing resources, submitting requests and feedback, and managing portal content.

## Features

Student features:
- Email authentication (login/register) with password reset
- Dashboard with recent announcements, request counts, and admin-response notifications
- Browse books/journals with debounced search and type filtering
- Search and filter the research repository by title, author, abstract, category, and year
- Submit book and journal suggestions with request tracking and admin notes
- Submit feedback and issue reports with a personal report history and admin responses
- View announcements and events

Admin features:
- Dashboard with registered accounts, pending requests, feedback, and announcements
- Manage registered accounts: edit name, program, and role; delete an account
- Research repository management with create, edit, and delete actions
- Books/Journals suggestion management with approve and reject actions
- Announcement and event management with create, update, and delete actions
- Feedback and issue management with status changes and admin responses
- Excel import for Books/Journals and Thesis Management, with a validation preview
- Search filtering on request, feedback, catalogue, and account management tables

## Tech Stack

- Frontend: React 19, TypeScript, Vite, React Router
- UI patterns: reusable cards, modal dialogs, tables, and responsive layouts
- Data import: SheetJS `xlsx`, lazily loaded only on the admin import screens
- Backend: Supabase Auth and PostgreSQL
- Security: Row Level Security policies in the SQL schema

## Project Structure

```text
src/
  components/
    auth/
    layout/
    ui/
  contexts/
  hooks/
    useAsyncData.ts        loading/error state for data fetching
    useDebouncedValue.ts   delays search input
    useExcelImport.ts      two-phase validated Excel import
    useToast.ts
  lib/
  pages/
    admin/
    auth/
    student/
  routes/
  services/
  types/
  utils/
    excelImport.ts         workbook parsing and cell coercion
    format.ts              date formatting and error helpers
    labels.ts              shared status/category label helpers
supabase/
  library-resources-only.sql
  schema.sql
```

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create a `.env` file in the project root (copy `.env.example`):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

> Only the anon key belongs in a `VITE_` variable. It is public by design and is
> protected by the Row Level Security policies. Never expose the service_role key.

3. Apply the database schema in the Supabase SQL editor:
   - Run [supabase/schema.sql](supabase/schema.sql) for a full install.
   - Run [supabase/library-resources-only.sql](supabase/library-resources-only.sql) if you
     only need the library resources tables and seed data.

   The script is idempotent: policies are dropped and recreated, so it is safe to
   re-run after a code change that alters a policy or constraint.

4. Create an admin account:
   - Register a user through the app (or via Supabase Auth).
   - Set `public.profiles.role` to `'admin'` for that user in the SQL editor.
   - You can also change roles from the admin **Registered Accounts** page.

5. Run the app:

```bash
npm run dev
```

## Database and RBAC

Schema and RLS policies are in [supabase/schema.sql](supabase/schema.sql).

Role-based control:
- Students can view approved resources, submit suggestions, track their own requests, and send feedback.
- Admins can manage announcements, research, requests, feedback, and registered accounts.

### Role escalation guard

`profiles.role` is protected by a `BEFORE` trigger (`trg_guard_profile_role`) rather than by a
`WITH CHECK` clause on the RLS policy. This is deliberate: an `UPDATE` policy with no
`WITH CHECK` reuses its `USING` expression for value validation, and a `WITH CHECK` that reads
`public.profiles` from a policy on `public.profiles` raises *"infinite recursion detected in
policy"*. The trigger enforces that only an authenticated admin can change a role or a
self-owned email address, and `trg_guard_profile_insert` forces `role = 'student'` on signup.

Verified behaviour: `supabase.from('profiles').update({ role: 'admin' }).eq('id', myId)` as a
signed-in student is rejected with `42501`.

The fix was written from PostgreSQL's documented semantics and has **not** been executed against a
live database. To confirm it in your own project, see [supabase/verify-rls.md](supabase/verify-rls.md)
(read-only assertions plus a behavioural checklist, with a one-line rollback if the guard turns out
to be too strict).

## Excel Import

Both importers parse the whole workbook first, show a preview, and only write after you confirm.

- The header row is located automatically, so a title or banner row above the real headers is
  tolerated. If no recognisable header row is found the import fails with a clear message.
- Reported row numbers match the actual spreadsheet rows, and blank rows are skipped.
- Unreadable values are **coerced and reported** rather than silently mangled:
  - a Year cell that Excel auto-formatted as a date (`1/15/20`) is read as `2020`
  - an unparseable Total Copies becomes `1`
  - a missing Available Copies falls back to Total Copies, so a book is never imported
    with zero available copies
  - an out-of-range year is clamped to 1900–next year
  - an unrecognised resource type or thesis category falls back to the default and is reported
- Rows already in the system are detected and skipped, so re-importing a workbook does not
  duplicate the catalogue.
- Limits: 10 MB, 5000 data rows, `.xlsx/.xlsm/.xlsb/.xls/.csv`.
- Imports are a single bulk insert rather than one request per row.

## Known Limitations

- `resource_borrow_transactions` is defined in the schema but is not used by the app. There is no
  borrowing UI, and `library_resources.available_copies` is therefore a plain count rather than
  live loan accounting.
- Research entries are created as `approved` by the manual form and by the importer. There is no
  separate review workflow.
- `file_url` is stored from an import column but has no upload or viewer UI. If you add a public
  storage bucket, note that a public URL bypasses RLS, so unapproved documents would be readable
  by anyone holding the link. Use a private bucket with signed URLs instead.
- No pagination. Tables render the full result set.

## Build

```bash
npm run build
```

## Tests

```bash
npm test          # single run
npm run test:watch
```

The suite covers the two areas where silent data corruption was found and fixed, so the behaviour
cannot regress silently:

- `src/utils/excelImport.test.ts` — cell coercion and year parsing, the true-row-number guarantee,
  banner-row header detection, blank-row skipping, and the file size/type/row-cap guards. The
  load-bearing assertion is that a blank or unreadable cell returns `undefined` and **never** `0`,
  because `0` is not nullish and therefore defeats every `?? fallback` at the call sites.
- `src/services/libraryService.test.ts` — the PostgREST search sanitizer cannot be made to emit a
  filter separator, so a search box can no longer widen the query it is interpolated into.

There is no component or end-to-end testing yet.

## Deploy to Vercel

This app is ready for Vercel as a Vite SPA.

1. Push the repository to GitHub.
2. Import the repo into Vercel.
3. Use these project settings:
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. Add these environment variables in the Vercel dashboard:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Deploy.

The included [vercel.json](vercel.json) file adds a rewrite so React Router routes work on refresh and direct links.
