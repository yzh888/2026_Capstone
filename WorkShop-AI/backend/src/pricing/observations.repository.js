'use strict';
// Private Backend adapter. No request body, address, customer ID or quote enters aggregates.
async function read(context,policy,client,now){
 const category=context.categories.length===1?context.categories[0].id:null,g=context.geography?.summary;
 if(!category)throw Error('Resolved analytics category required.');
 await client.query("SET LOCAL TIME ZONE 'UTC'");
 // Prevent source-event inserts/purges after the final commitment check and
 // before assistant persistence on this same transaction/client.
 await client.query('LOCK TABLE pricing_declaration_events,pricing_demand_events,pricing_observation_coverage IN SHARE MODE');
 const coverage=(await client.query("SELECT kind,to_char(started_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS started_at FROM pricing_observation_coverage ORDER BY kind")).rows;
 const events=(await client.query(`SELECT e.id::text,e.service_id,e.provider_id,e.category_id,e.event_kind,e.snapshot,
  to_char(e.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at,p.user_id AS provider_user_id,
  (u.account_status='active' AND p.operational_status='active' AND p.verification_status NOT IN ('rejected','suspended')
   AND EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code='provider')) AS provider_active
  FROM pricing_declaration_events e JOIN providers p ON p.id=e.provider_id JOIN users u ON u.id=p.user_id
  WHERE e.service_id IS NOT NULL AND e.category_id=$1 AND e.recorded_at<=$2
  ORDER BY e.recorded_at DESC,e.id DESC LIMIT 5001`,[category,now])).rows;
 // Full UTC day grid includes explicit zero-event buckets only inside captured coverage.
 const rawBuckets=g?.country_code&&g.city?(await client.query(`SELECT to_char(b.start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS start,
  to_char((b.start+interval '1 day') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS end,count(e.request_id)::integer AS count,
  bool_and(e.request_id IS NULL OR (e.recorded_at IS NOT NULL AND e.recorded_at>=e.submitted_at
   AND e.recorded_at<b.start+interval '1 day' AND e.recorded_at<=$7)) AS available
  FROM generate_series($1::timestamptz,$2::timestamptz-interval '1 day',interval '1 day') b(start)
  LEFT JOIN pricing_demand_events e ON e.submitted_at>=b.start AND e.submitted_at<b.start+interval '1 day'
   AND e.category_id=$3 AND e.country_code=$4 AND e.city=$5 AND e.district IS NOT DISTINCT FROM $6
  GROUP BY b.start ORDER BY b.start`,[policy.demand_window.start,policy.demand_window.end,category,g.country_code,g.city,g.district,now])).rows:[];
 // Late/unknown ingestion is incomplete coverage, never a zero or backdated
 // training sample. Every feature count was available before its bucket ended.
 const buckets=rawBuckets.every(b=>b.available===true)?rawBuckets.map(({available,...b})=>b):[];
 return {history:{events:events.length>5000?[]:events,overflow:events.length>5000,
   coverage_started_at:events.length>5000?null:coverage.find(c=>c.kind==='declarations')?.started_at??null},
  demand:{buckets,coverage_started_at:g?.country_code&&g.city?coverage.find(c=>c.kind==='submitted_requests')?.started_at??null:null}};
}
module.exports={read};
