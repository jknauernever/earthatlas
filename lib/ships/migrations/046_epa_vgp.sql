-- /ships: EPA Vessel General Permit filings (Notices of Intent) that name a Washington port (Josh 2026-12-23).
-- Widening only; no existing row can violate the new checks. Code: lib/ships/epaVgp.js, scripts/ships/import-epa-vgp.mjs.
--
-- 1. New evidence class 'self_declared': what a vessel's operator stated to a public authority, not verified by it.
--    Never 'registry' and never 'verified_report'.
-- 2. New attributes, one claim per filing (the existing 'scrubber' is used when the filing lists scrubber effluent as a
--    discharge to be TREATED): permit_discharges, permit_discharges_treated, permit_discharges_monitored,
--    ballast_capacity_m3 (raw value + unit in detail), hull_coating, permit_operator (never mixed with 'operator'),
--    permit_ports (ports the operator expected to visit, not calls).
-- 3. Source 'epa-vgp-noi', entity kind 'epa_vgp_permit' keyed by the 2013 VGP Tracking Number. Rows are stored
--    exactly as EPA exports them, the operator's IRS EIN included (Josh 2026-12-23: keep it in the stored record, leave it
--    off the card), so no claim carries it. Entities attach by IMO (resolver v1.11) and never create a vessel.

ALTER TABLE {{S}}.assertions DROP CONSTRAINT assertions_evidence_class_check;
ALTER TABLE {{S}}.assertions ADD CONSTRAINT assertions_evidence_class_check CHECK (evidence_class IN (
  'registry', 'derived_identity', 'ais_self_reported', 'ais_published', 'community_curated',
  'inferred', 'unverified',
  'verified_report',
  'operator_published',
  'self_declared'));

ALTER TABLE {{S}}.assertions DROP CONSTRAINT assertions_attribute_check;
ALTER TABLE {{S}}.assertions ADD CONSTRAINT assertions_attribute_check CHECK (attribute IN (
  'imo', 'mmsi', 'callsign', 'name', 'flag',
  'vessel_type', 'gear_type', 'length_m', 'width_m', 'tonnage_gt', 'transceiver',
  'registry_owner', 'registered_owner', 'beneficial_owner', 'owner',
  'operator', 'ship_manager', 'technical_manager',
  'commercial_manager', 'bareboat_charterer', 'ism_manager',
  'authorization',
  'vessel_class', 'builder', 'draft_m', 'max_capacity', 'service_entry', 'service_retirement',
  'port_of_registry', 'event', 'instance_of', 'image',
  'official_number', 'hull_id', 'year_built', 'net_tonnage', 'depth_m', 'hull_material',
  'propulsion', 'registration_status', 'certificate', 'radio_licensee', 'uscg_activity',
  'scrubber', 'equivalent_compliance',
  'emissions_report',
  'description', 'speed_kn',
  'permit_discharges', 'permit_discharges_treated', 'permit_discharges_monitored', 'ballast_capacity_m3',
  'hull_coating', 'permit_operator', 'permit_ports'));
