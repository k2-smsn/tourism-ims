# Architecture

Islaya is a fictional travel agency. This system runs its trips from the first booking to the return home, and answers
one question for every booking: **can this trip leave, and if not, who has to act?**

The rules of the business are in [business-rules.md](business-rules.md). All names, contacts and example data are made
up.

## Stack

| Part | Choice |
|---|---|
| App | Next.js (App Router), React, TypeScript strict |
| Database | PostgreSQL 17, with Drizzle for queries and plain SQL files for changes to the tables |
| Sign-in | Sessions stored in PostgreSQL |
| AWS | CloudFront, Lambda, Aurora PostgreSQL Serverless, S3, SES and EventBridge Scheduler, described in Terraform |
| Tests | Vitest for module rules, Playwright for the browser |

## How the parts stay apart

```
src/app        pages and form actions. Reads the form, calls a module, shows the result.
src/modules    one folder for each module. Owns its rules and its tables.
src/jobs       work of the clock. Calls the modules.
src/platform   database, storage, mail, settings of the environment. Knows no business rules.
src/ui         design system. Knows no business rules.
```

1. **A module is used only through its `index.ts`.** Its other files are private, and ESLint refuses anything else.
   Work that nobody asks for, such as a reminder, has an entrance of its own: `system.ts`. Only the clock and the tools reach it.
2. **A table has one owner.** Another module asks the owner instead of reading or writing the table. The tests compare what
   each module says about its tables with PostgreSQL.
3. **Modules never import pages or Next.js**, so the same rule can serve a page, a scheduled job and a webhook.
4. **The module checks who is asking.** Every function that shows or changes something for a signed-in person takes that
   person as its first argument. A page that forgets a check cannot open a door.
5. **Functions that modules keep for each other need the database as their first argument.** Pages have no way to get it, so
   a page can only call functions that check the person. The few that take neither, such as the list of published trips, are
   named in `tests/modules/doors.test.ts` with the reason.
6. **A module announces what happened.** One table in `src/modules/events` says who reacts to it. The reactions run in the
   same database transaction, so everything is saved or nothing is.
7. **Outside services sit behind `src/platform`.** Changing the mail service changes one file. Pages reach only the parts that
   show something, such as dates and money, and never the database, the storage or the mail.
8. **Visitors do not need the database.** `showcase` keeps a saved copy of the published trips, the free seats and the contacts,
   and makes a new one after every change to them. Without a session that the app gave out, no page asks
   the database.
9. **Work of the clock has one entry.** `src/jobs` releases unpaid trips, reminds customers, renews the public pages, sends
   waiting emails, forgets old visits, deletes private details, notes and documents some time after a trip, and removes
   files that no record needs. Each job can run at any time and as often as wanted, and one failing trip or file does
   not hold up the others.
10. **PostgreSQL knows every private file.** `files` saves a row before it saves the bytes, and a record points to that row. So
    the database refuses to forget a file in use, and a file without a record is found by its row. A new module with
    uploads needs no entry in any list.
11. **PostgreSQL decides what may exist once.** A change names the rule of the table and the message for a person. Any other
    broken rule is a fault of the system, and nobody reads a message that is about something else.
12. **Every place for words has a decision.** Every column that can hold text is in `tests/modules/private-words.test.ts`,
    as something that a job deletes or that stays for a reason. A new column without a decision fails the tests.

### How a quiet system wakes

The database sleeps when nobody works, and needs about 22 seconds to wake.

- Every session and every link from an email carries a seal. The app checks it without the database, so a stranger cannot wake
  the database with one that is made up. Only the forms for signing in, for a new account and for a new password can.
- A person with a session, or with a link from an email, sees a page that says so. It opens the wanted page by itself.
- Forms wait for the database, and say why after three seconds. Nothing has to be typed twice.
- After 45 quiet seconds the app starts with new connections, because the old ones may be closed without a notice.
- A change uses one connection from start to end. Asking for a second one is an error, because enough people at the same
  moment would then wait for each other for ever.

### How money arrives

Bookings and invoices do not know where money comes from. `billing` owns what is owed, and `settle` is the only way in. A
proof that accounting checked is one source. Another one, such as an online payment, can be added as its own module
without a change to bookings, invoices or orders.

## Design

The design puts the trip first and keeps controls quiet until they are needed.

1. **One main action on a screen.** Everything else is visibly secondary.
2. **Clear before clever.** Words say what happens. Colour is never the only sign.
3. **Show a little, then more.** A list opens a detail, and a detail opens a form.
4. **Forgiving.** Typed values survive a mistake, and a step that cannot be undone asks first.
5. **For everybody.** Keyboard, screen reader, large text, light and dark, and less motion for people who ask for it.

The mark of Islaya is the **readiness ring**: six parts that close as a trip gets ready.

## On AWS

```
visitor ── CloudFront ─┬─ /_next/static/*   private bucket with static files
                       └─ everything else   Lambda with the Next.js server ─┬─ Aurora PostgreSQL, asleep when unused
timer, twice a day ───────────────────────  Lambda with the jobs ───────────┼─ private bucket with documents and photos
                                                                            └─ SES for emails
timer, every hour ────────────────────────  Lambda that renews example data, only on a website for trying the system
```

- **Nothing costs money by the hour while nobody is here.** The database sleeps after five minutes, and there is no private
  network, load balancer or server that is always on.
- **The address of the function is public, and answers nobody.** CloudFront cannot sign the forms that a browser sends. It
  adds a secret to every request instead, and the app refuses a request without it.
- **The app has no password.** It signs in to the database with a token of its role that is valid for minutes. The
  role in the database owns nothing: `db/rights.sql` lists what it may do, and the tests run with the same rights.
- **A failure sends an email.** This is for the timed work, where nobody looks at a page, for pages that end with an error, and
  for a database that is awake for much longer than usual.
- **Deleted documents are gone.** The bucket keeps no older versions.
- **Example data starts over every hour.** This is for a website where people try the system, and it is off unless it is asked for.
  The new data is made in a second database and takes the place of the old one in one step, so nobody sees it half filled, and a
  failure leaves the old data. A file notes each sign-in. Without one since the last time, the database is left asleep, and the data
  is renewed once a day, because the example trips are planned around the present day. Only this function may sign in as the owner
  of the tables.
- **The same code runs everywhere.** Settings of the environment choose between a folder and S3, a folder and SES, and a password
  and a token. `.env.example` explains each one.
