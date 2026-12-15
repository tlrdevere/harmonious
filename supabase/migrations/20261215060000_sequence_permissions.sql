-- Reconcile inherited project defaults with the application role contract.
-- Do not change the counters, event history, audit rows or future defaults.
revoke all on sequence public.harmonious_facilitation_audit_id_seq,
  public.harmonious_activity_events_id_seq from public, anon, authenticated;
revoke update on sequence public.harmonious_facilitation_audit_id_seq,
  public.harmonious_activity_events_id_seq from service_role;
grant usage, select on sequence public.harmonious_facilitation_audit_id_seq,
  public.harmonious_activity_events_id_seq to service_role;
