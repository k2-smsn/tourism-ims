# Business rules

What the agency does, and the limits that every module keeps.

## Roles

Each kind of work belongs to one role. Nobody approves their own request, and seniority does not open other jobs.

| Role | Work |
|---|---|
| Administrator | Accounts, role permissions, settings, audit trail. Sees no trips and no money |
| Manager | Services, departures, employees, assigning orders, announcements, all reports, audit trail |
| Travel staff | Customers, quotations, appointments, bookings, suppliers, the orders assigned to them |
| Accounting | Invoices, charges, payment checks, refunds, financial reports |
| Tour guide | The departures assigned to them |
| Customer | Their own trips |

Customers can be viewed by the manager, travel staff and accounting. Invoices can be viewed by the same three.
A role permission can be taken away and given back, but never given to a role whose job it is not.
When a permission is taken away, a page leaves out what belongs to it and shows the rest.
A person is signed out after an hour without use, and after twelve hours in any case.
After 5 wrong passwords for one email, or 30 from one internet address, nobody signs in from there for 15 minutes. With the
newer kind of address (IPv6), the whole network of a home or server counts as one. A browser in which somebody signed in to the
account before, or chose its password, has five attempts of its own. So a stranger cannot lock that person out.

## Trip readiness

Six checks. Each has a state in words, somebody who has to act, and a due date.

| Check | Done when | Acts | Due |
|---|---|---|---|
| Payment | Nothing is owed | Customer, or staff while a payment is being checked | Next payment date |
| Traveler details | Everybody on the booking is listed | Customer | 14 days before travel |
| Travel documents | Every needed document is verified, and every needed passport has a number and lasts six months after the trip | Customer, or staff while files wait for a check | 14 days before travel |
| Reservations | No open supplier task | Staff | First open task |
| Preparation | No other open task | Staff | First open task |
| Assigned staff | An employee is assigned, and a guide for a scheduled tour | Staff | 10 days before travel |

Everything done means **Ready**. A late check, or an open one within seven days of travel, means **At risk**. Anything
else is **Needs work**.

## How records move

| Record | Path | Other ends |
|---|---|---|
| Quotation | Requested, Sent, Accepted | Declined, Expired |
| Booking | Pending, Confirmed, Completed | Cancelled before completion. A moved trip keeps its state |
| Service order | Unassigned, Assigned, In progress, Completed | On hold, Cancelled with its booking |
| Task | To do, Done | Skipped. Both can be reopened |
| Payment proof | Pending, Verified | Rejected with a reason |
| Refund | Pending, Released | Replaced when the invoice changes first |
| Travel document | Pending, Verified | Rejected, then replaced |
| Departure | Open, Closed, Completed | Cancelled before the trip ends |
| Appointment | Pending, Confirmed, Completed | Cancelled. A moved appointment is confirmed |
| Change request, leave | Pending, Approved | Rejected |

## Bookings and seats

- A booking has one service, one invoice and, once confirmed, one service order.
- Seats are held while a booking is unpaid, for 48 hours. A booking with any payment is never released by itself.
- A customer holds seats for up to three unpaid bookings. A booking takes up to 50 people.
- Verified payments that cover the down payment confirm the booking and open its service order with the standard tasks.
  Staff can confirm without a payment by giving a reason.
- A customer cancels an unpaid booking at once. After a payment they send a request, and travel staff answer it.
- A booking is not cancelled while a payment is being checked. When the agency cancels a departure, a payment that is
  checked later is refunded in full.
- A request that still waits when the trip is completed is closed by itself, with a note that the customer can read.
- Rescheduling moves the due dates and open tasks with the trip, and can add a fee of PHP 500.
- Trips can be booked from tomorrow up to two years ahead.
- A trip is booked at the price that was on the page. When the price changed since then, the new one has to be looked at first.

## Money

- The down payment is a percentage of the service, usually 30. The balance is due 15 days before travel. A trip too
  close for a second payment is paid in full at once.
- A payment is at least one peso and never more than what is left. Up to three can wait for a check on one booking.
- The same reference number counts once for a customer, unless the first was rejected.
- Refunds: all of it 30 days or more before travel, half from 15 days, nothing after that. A trip cancelled by the
  agency is refunded in full. Money above the price is always returned.
- Travel staff never change amounts. Only accounting verifies, charges and refunds.

## Orders, travelers and employees

- One employee works on an order. Only that person changes it. The manager assigns it and does not do the work.
- Before somebody is assigned, any travel staff can check documents on the booking.
- An order is completed when the trip is over, the invoice is fully paid, nothing is being checked or owed back, and no
  task is open. For a scheduled tour, the guide finishes the departure first. A completed order completes the booking.
- A reservation is done with the name of a supplier and their reference. A skipped task needs a reason.
- Changing the name, birthdate or passport of a traveler sends verified documents back for a check.
- Customers enter travelers and send documents themselves, until the trip starts. A new file replaces one that is waiting or
  was rejected, and the old one is deleted.
- Travel staff enter travelers, send documents and payments, and accept a price only for a customer who cannot do it
  online, because there is no account or it is closed. When the account is opened again, the customer does it again.
- Documents are checked until the trip is completed or cancelled.
- Birthdates, passport numbers, special needs, emergency contacts and the files of IDs, passports and visas are deleted 30
  days after the last day of the trip, or 30 days after it was cancelled. Names and payment proofs stay.
- What people wrote themselves is deleted at the same time: the note of a booking, the reason for a change, and the wishes
  for a quotation. The wishes of a declined quotation are deleted 30 days after the answer.
- The records of the office stay: the topic of a visit and why it was cancelled, the reason for a leave, and every message.
- An ID or passport opens only for the customer and the travel staff who work on the trip. A guide sees the names, special
  needs and emergency contacts of the own group. A payment proof opens for the customer, accounting and the manager. Travel
  staff open it only for a customer who cannot send it online.
- A guide cannot have two departures on the same dates. Only the guide informs the group and finishes the departure. The
  manager does it for a departure without a guide.
- An employee with open work cannot be made inactive or lose the role that the work needs.
- Appointments last 60 minutes, from the next day up to 90 days ahead, Monday to Saturday from 9 AM, with a rest at noon.
  A customer has up to three at a time. Whoever confirms an appointment receives the customer, and only that person
  finishes it.
- Nobody goes on leave or changes roles with an appointment on those days.

## Quotations

- Only services on request are priced with a quotation. It is valid for seven days.
- The price of a sent quotation changes only by sending it again. Somebody who still has the earlier one open cannot accept it
  any more.
- A customer has up to five quotation requests waiting. A quotation covers up to 100 people.

## Reports

- Money counts on the day accounting verified the payment or released the refund. Trips count on the day they were booked,
  and seats on the day the tour leaves.
- What customers owe, what is late and what has to be sent back is always as of today.
- The manager sees both reports, and accounting the one about money.

## Messages

- A customer hears of every answer and every change to their trip, in the app and by email. Staff read theirs in the app.
- Nobody gets a message about something they did themselves. A customer without an account gets the email only, and an email to
  somebody without an open account has no link. Without an email, the person who works on the trip is asked to call.
- Work that any colleague can take is a number in the menu, and not a message to all of them.
- A reminder of what the customer still has to do comes seven days before, the day before, and once when it is late.
- The manager sends announcements to customers, staff or everybody. They are not emailed.
- An email that could not be sent is tried five times. The change it is about is saved in any case.

## Audit trail

- It says who did what, when, and what changed. It says that a passport number, birthdate, address, special need or
  emergency contact changed, but not what it is. It says that a customer asked to move or cancel a trip, but not why.
- Opening a travel document or a payment proof is recorded.
- Nobody can edit or delete an entry, and a change made around the system can be found.
