# Islaya

Islaya is a fictional travel agency, and this is the system it runs on. It follows a trip from the first booking to the
return home, and answers one question for every booking: **can this trip leave, and if not, who has to act?**

All names, contacts and example data are made up.

## What it does

| For | What they do here |
|---|---|
| Visitors | See the trips, the open departures and the prices |
| Customers | Book, pay by bank transfer, list who travels, send documents, ask for a price or an office visit |
| Travel staff | Prepare the trips assigned to them, price trips on request, check documents, receive customers |
| Accounting | Check payments, change amounts, send refunds, read the money report |
| Tour guides | See their departures and group, write to the group, finish the tour |
| Manager | Plan services and departures, assign work, answer leave, read every report |
| Administrator | Accounts, role permissions, settings and the audit trail, but no trips and no money |

Each trip has a **readiness ring** with six parts: payment, traveler details, travel documents, reservations, preparation
and assigned staff. An open part says who has to act and until when.

## Try it

The system runs at **https://d1orl2j20mpqls.cloudfront.net** with example people and trips. Every account below has the
password `Trip21efbd85883c1`. The administrator is not open to testers.

| Email | Role | What to try |
|---|---|---|
| `lia@travelers.example`, `marco@travelers.example`, `ines@travelers.example`, `theo@travelers.example` | Customer | Book a trip, send a payment, list who travels, ask for an office visit |
| `planner@islaya.example`, `planner2@islaya.example` | Travel staff | Prepare a trip, order rooms and boats, answer a request for a price |
| `accounting@islaya.example` | Accounting | Check a payment, change an invoice, read the money report |
| `guide@islaya.example`, `guide2@islaya.example` | Tour guide | See the group, write to it, ask for leave |
| `manager@islaya.example` | Manager | Plan a departure, assign work, answer leave, read the reports |

A good first round: book a trip as `lia` and send a payment, check it as `accounting`, then sign in as `lia` again and look at
the ring of the trip.

- After a quiet time, the first sign-in takes about 20 seconds, because the database has to wake.
- Everything starts over on the hour. What you did is gone then, and you have to sign in again.
- Everybody shares these accounts, so enter no real names, papers or receipts.
- A new account needs a link from an email, and this copy sends emails only to confirmed addresses. The accounts above do
  not need one.

## Start it

It needs Node.js 24 or newer. The database comes with the packages, so nothing else has to be installed.

```sh
npm install
npm run dev
```

The first start copies `.env.example` to `.env`, creates a local PostgreSQL and opens http://localhost:3000. Fill the empty
system with example people and trips from a second window:

```sh
npm run examples
```

It prints the password and the email address of every example person. To begin with your own administrator instead:

```sh
npm run admin:invite -- "Ada Reyes" ada@islaya.example
```

Emails are not sent on a local machine. They are written to `.local/mail`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the database and the app |
| `npm run jobs` | Runs what belongs to the clock once: unpaid trips, reminders, public pages, waiting emails, old visits, private details, notes and documents after a trip, files without a record |
| `npm run typecheck`, `npm run lint` | Check the types and the borders between the parts |
| `npm test` | Tests every rule against a real PostgreSQL |
| `npm run build`, then `npm run test:browser` | Tests the built app in a browser |
| `npm run test:checks -- <module>` | Takes each check of a module out, one at a time, and proves that a test notices. It needs `npm run test:server` in another window |

GitHub runs the types, the lint, the tests of the rules and the browser tests for every push to `main` and every pull
request. See `.github/workflows/checks.yml`. Every week, and after every change to the packages, it also looks for known security
problems in them.

## Put it on AWS

The files in `infra/terraform` describe everything. They need a profile of the AWS CLI and a file `terraform.tfvars` like the
example next to it. What it is made of, and why, is in [docs/architecture.md](docs/architecture.md#on-aws).

1. `npm run build`, then `npm run pack` puts together what AWS runs.
2. `terraform apply` in `infra/terraform`. The first run shows the address of the website, which goes into
   `terraform.tfvars` for a second run.
3. `npm run upload:static -- <bucket>` uploads scripts, styles, fonts and pictures.
4. `npm run db:prepare` makes the database and applies new changes. It needs the settings for AWS in `.env.example`.

For a new version, repeat steps 1 and 4, then 3, and then 2, so nothing new is asked for before it is there.

A website where people only try the system can start over every hour. `examples_start_over` in `terraform.tfvars` turns this on.
**It replaces everything in the database and all files**, so it stays off for real data. Publish a new version of such a website
between two full hours, because on the hour the old version would make its own tables again.

## Read more

- [Architecture](docs/architecture.md): how the parts stay apart
- [Business rules](docs/business-rules.md): what the agency does, and the limits that every module keeps

## Photos

The photos in `src/ui/pictures` are by Michael Angelo Luna, Lyndon Aguila, CEphoto (Uwe Aranas), Arne Müseler and Anne Dirkse, from
Wikimedia Commons. They are cropped and keep their own licences, CC BY-SA 4.0, 3.0 and 3.0 DE. The footer of the website and
`src/ui/scene.tsx` link to each source.
