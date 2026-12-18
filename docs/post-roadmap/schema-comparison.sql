-- Worker 73 schema, also used by Worker 74. Single catalog-only read.
-- Reference digests from applying the first 22 migrations through
-- questionnaire_consent in an empty disposable database (PGlite 0.5.8).
-- No application rows, sequence positions, grants or Auth data are included.
-- PostgreSQL may render identical definitions differently across versions.
-- Investigate any mismatch before considering a change to this baseline.
with objects as (
  select c.* from pg_catalog.pg_class c
  where c.relnamespace = 'public'::regnamespace
    and starts_with(c.relname, 'harmonious_') and c.relkind in ('r','p','v','m','f','S')
), definitions(kind, descriptor) as (
  select 'tables', jsonb_build_array(c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
    c.relpersistence, c.relreplident, c.reloptions)
  from objects c where c.relkind <> 'S'
  union all
  select 'columns', jsonb_build_array(c.relname, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod),
    a.attnotnull, a.attidentity, a.attgenerated, col.collname, pg_get_expr(d.adbin, d.adrelid))
  from objects c join pg_catalog.pg_attribute a on a.attrelid=c.oid
    left join pg_catalog.pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
    left join pg_catalog.pg_collation col on col.oid=a.attcollation
  where c.relkind <> 'S' and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraints', jsonb_build_array(c.relname, k.conname, k.contype, k.convalidated, pg_get_constraintdef(k.oid))
  from objects c join pg_catalog.pg_constraint k on k.conrelid=c.oid where k.contype <> 'n'
  union all
  select 'indexes', jsonb_build_array(c.relname, pg_get_indexdef(i.indexrelid), i.indisvalid, i.indisready)
  from objects c join pg_catalog.pg_index i on i.indrelid=c.oid
  union all
  select 'triggers', jsonb_build_array(c.relname, t.tgenabled, pg_get_triggerdef(t.oid))
  from objects c join pg_catalog.pg_trigger t on t.tgrelid=c.oid where not t.tgisinternal
  union all
  select 'functions', jsonb_build_array(replace(pg_get_functiondef(p.oid), chr(13)||chr(10), chr(10)))
  from pg_catalog.pg_proc p
  where p.pronamespace='public'::regnamespace and starts_with(p.proname,'harmonious_') and p.prokind='f'
  union all
  select 'sequences', jsonb_build_array(c.relname, format_type(s.seqtypid, null), s.seqstart, s.seqincrement,
    s.seqmin, s.seqmax, s.seqcache, s.seqcycle)
  from objects c join pg_catalog.pg_sequence s on s.seqrelid=c.oid
  union all
  select 'policies', jsonb_build_array(c.relname, p.polname, p.polcmd, p.polpermissive,
    pg_get_expr(p.polqual,p.polrelid), pg_get_expr(p.polwithcheck,p.polrelid))
  from objects c join pg_catalog.pg_policy p on p.polrelid=c.oid
), expected(kind, n, digest) as (values
  ('columns', 61, '46686273e65f72fbc88eedddbefc4ae3ddf97118d1834f5dbaf31501afdd94e0'),
  ('constraints', 42, '269542f904e480a6d6341dd1180474c6f1abaebf74101e34caee96a7c6396dea'),
  ('functions', 40, '9edd1b04cd43d17c525c3257775c59728ccba61b226f16b32d95c2610f01a636'),
  ('indexes', 19, '891d8d3aae233902d597ec7d37b3e97d832e3cd21ba8083147f724e4d27ed670'),
  ('policies', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('sequences', 2, '1b19edd1d78860c6735371a83af5c3b258541ee18885ffcb74553212ac8513e5'),
  ('tables', 9, 'a0e9d69f8a22213137a5b83ce0846d1d036527d038ac83ffd3420df12cde6b47'),
  ('triggers', 18, 'd560e54ac8375290fc32a73688e78903c47f8b465832e3e6ce1fedfa4bb1ba63')
), actual as (
  select e.kind, count(d.descriptor)::int as n,
    encode(sha256(convert_to(coalesce(string_agg(d.descriptor::text, chr(10)
      order by d.descriptor::text collate "C"), ''), 'UTF8')), 'hex') as digest
  from expected e left join definitions d using(kind)
  group by e.kind
)
select a.kind, a.n as observed, e.n as expected, a.n = e.n and a.digest = e.digest as matches
from actual a join expected e using(kind)
order by a.kind collate "C";
