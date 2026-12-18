-- Effective permissions after steps 28 and 31 on the original nine tables
-- and two counters. PostgreSQL 17+. One catalog read, no records or values.
-- Expect eleven rows and three true checks in each. Missing objects or roles
-- must stop the check. Review any failures before considering more changes.
with tables(name, rights) as (values
  ('records',                 'SELECT INSERT UPDATE'),
  ('generation',              'SELECT INSERT UPDATE'),
  ('facilitation_grants',     'SELECT INSERT UPDATE'),
  ('facilitation_drafts',     'SELECT INSERT UPDATE'),
  ('facilitation_operations', 'SELECT INSERT'),
  ('facilitation_audit',      'SELECT INSERT'),
  ('activity_events',         'SELECT INSERT'),
  ('activity_recipients',     'SELECT INSERT'),
  ('activity_mutes',          'SELECT INSERT DELETE')
), objects as (
  select name, ('public.harmonious_' || name)::regclass as id, string_to_array(rights, ' ') as allowed
  from tables
), roles(who) as (values ('anon'::name), ('authenticated'::name)), counters(name, id) as (values
  ('activity_events_id_seq', 'public.harmonious_activity_events_id_seq'::regclass),
  ('facilitation_audit_id_seq', 'public.harmonious_facilitation_audit_id_seq'::regclass)
)
select o.name,
  not exists (select from roles where
    has_table_privilege(who, id, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    or has_any_column_privilege(who, id, 'SELECT,INSERT,UPDATE,REFERENCES')) as browser_denied,
  (select bool_and(has_table_privilege('service_role', id, priv) = (priv = any(allowed)))
   from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) priv)
    as service_matches,
  (select bool_and(has_column_privilege('service_role', id, a.attnum, priv) =
      (priv = any(allowed) or (o.name = 'activity_recipients' and priv = 'UPDATE'
        and a.attname in ('read_at','suppressed'))))
   from pg_catalog.pg_attribute a cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) priv
   where a.attrelid = o.id and a.attnum > 0 and not a.attisdropped) as columns_match
from objects o
union all
select name,
  not exists (select from roles where has_sequence_privilege(who, id, 'USAGE,SELECT,UPDATE')),
  has_sequence_privilege('service_role', id, 'USAGE') and has_sequence_privilege('service_role', id, 'SELECT')
    and not has_sequence_privilege('service_role', id, 'UPDATE'),
  true -- Column grants do not apply to counters.
from counters
order by name;
