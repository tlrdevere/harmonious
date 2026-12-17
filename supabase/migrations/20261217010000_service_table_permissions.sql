-- A fresh hosted project can grant all table privileges to service_role
-- before the original application grants take effect. Reset only those
-- nine application tables, preserving the narrower Activity column grant.
revoke all privileges on table
  public.harmonious_records, public.harmonious_generation,
  public.harmonious_facilitation_grants, public.harmonious_facilitation_drafts,
  public.harmonious_facilitation_operations, public.harmonious_facilitation_audit,
  public.harmonious_activity_events, public.harmonious_activity_recipients,
  public.harmonious_activity_mutes
from service_role;

grant select, insert, update on table
  public.harmonious_records, public.harmonious_generation,
  public.harmonious_facilitation_grants, public.harmonious_facilitation_drafts
to service_role;
grant select, insert on table
  public.harmonious_facilitation_operations, public.harmonious_facilitation_audit,
  public.harmonious_activity_events, public.harmonious_activity_recipients
to service_role;
grant update (read_at, suppressed) on public.harmonious_activity_recipients to service_role;
grant select, insert, delete on public.harmonious_activity_mutes to service_role;
