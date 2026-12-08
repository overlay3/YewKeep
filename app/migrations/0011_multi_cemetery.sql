-- One account, several cemeteries: work orders belong to a cemetery like spaces and requests do.
ALTER TABLE work_orders ADD COLUMN cemetery_id TEXT;
UPDATE work_orders SET cemetery_id = (SELECT s.cemetery_id FROM spaces s WHERE s.id = work_orders.space_id) WHERE space_id IS NOT NULL;
UPDATE work_orders SET cemetery_id = (SELECT r.cemetery_id FROM requests r WHERE r.id = work_orders.request_id) WHERE cemetery_id IS NULL AND request_id IS NOT NULL;
UPDATE work_orders SET cemetery_id = (SELECT c.id FROM cemeteries c WHERE c.org_id = work_orders.org_id ORDER BY c.created_at LIMIT 1) WHERE cemetery_id IS NULL;
CREATE INDEX work_orders_cemetery ON work_orders(cemetery_id, status);
CREATE INDEX requests_cemetery ON requests(cemetery_id, status);
