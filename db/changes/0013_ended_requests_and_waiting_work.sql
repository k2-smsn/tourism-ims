-- REQUESTS OF TRIPS THAT ARE OVER
-- A request that still waits when a trip is completed is closed. This closes the ones from before that rule.
UPDATE change_requests SET status = 'rejected', answer = 'The trip was over before the office answered.'
FROM bookings
WHERE bookings.id = change_requests.booking_id AND bookings.status = 'completed' AND change_requests.status = 'pending';

-- WORK THAT WAITS
-- The menu of the staff counts it on every page. Most rows are done, so an index of the open ones stays small.
CREATE INDEX quotations_waiting ON quotations (id) WHERE status = 'requested';
CREATE INDEX appointments_waiting ON appointments (id) WHERE status = 'pending';
CREATE INDEX payment_proofs_waiting ON payment_proofs (id) WHERE status = 'pending';
CREATE INDEX service_orders_waiting ON service_orders (id) WHERE status = 'open' AND assigned_to IS NULL;
CREATE INDEX leaves_waiting ON leaves (id) WHERE status = 'pending';

-- No query sorts or searches by the name in small letters.
DROP INDEX customers_by_name;
