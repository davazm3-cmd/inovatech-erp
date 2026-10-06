-- 008: los eventos anteriores al schema 2 no llevan instantánea de demanda. Quedan publicados
-- y con entrega registrada como omitida para el consumidor de reservas: el dispatcher
-- ignora el pasado y ningún evento histórico genera reservas.
INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome)
SELECT laboratory_id,id,'inventory_reservation_consumer',
 jsonb_build_object('status','skipped','reason','legacy_schema_1','migration','008')
FROM business_events WHERE schema_version='1' AND published_at IS NULL;
UPDATE business_events SET published_at=now() WHERE schema_version='1' AND published_at IS NULL;
