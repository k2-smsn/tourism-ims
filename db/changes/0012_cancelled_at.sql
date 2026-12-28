-- WHEN A TRIP WAS CANCELLED
-- Travel documents are deleted some time after the trip is over, and a cancelled trip is over on this day. A trip that is
-- already cancelled counts from the day of this change.
ALTER TABLE bookings ADD COLUMN cancelled_at timestamptz;
UPDATE bookings SET cancelled_at = now() WHERE status = 'cancelled';
ALTER TABLE bookings ADD CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL));
