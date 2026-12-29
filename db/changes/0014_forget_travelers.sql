-- DETAILS THAT ARE DELETED AFTER A TRIP
-- Only the name of a traveler stays. The rest is empty after the trip was over for some time, and always together.
ALTER TABLE travelers ALTER COLUMN birthdate DROP NOT NULL, ALTER COLUMN emergency_contact DROP NOT NULL;
ALTER TABLE travelers ADD CHECK ((birthdate IS NULL) = (emergency_contact IS NULL));
ALTER TABLE travelers ADD CHECK (birthdate IS NOT NULL OR (needs IS NULL AND passport_number IS NULL));

-- The daily search looks only at trips that still have details.
CREATE INDEX travelers_with_details ON travelers (booking_id) WHERE birthdate IS NOT NULL;
