'use strict';
const {declarationSchema}=require('./declaration-contract');
const {AppError}=require('../utils/app-error');
const fail=()=>{throw new AppError(404,'PRICING_SOURCE_NOT_FOUND','Price source is unavailable.');};
const revision=alias=>`to_char(${alias}.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
// Owner restrictions are part of SQL; quote amounts never materialize for another customer.
async function readSource(kind,id,userId,client,{provider=false,reviewer=false,lock=false}={}){
  if(!['service','quote'].includes(kind))fail();
  const quote=kind==='quote';
  const text=`SELECT x.id,x.provider_id,${quote?"x.service_id,r.category_id,r.location_id,r.customer_id,r.currency AS request_currency,r.status AS request_status,x.expires_at,EXISTS(SELECT 1 FROM services s WHERE s.id=x.service_id AND s.provider_id=x.provider_id AND s.category_id=r.category_id AND s.status='active') AS service_eligible,":'x.category_id,'}
    x.price_minor::text AS amount_minor,x.currency,x.status,${revision('x')} AS source_revision,
    p.user_id AS provider_user_id,d.id AS declaration_id,d.details,d.amount_minor::text AS declared_amount_minor,
    d.currency AS declared_currency,d.category_id AS declared_category_id,d.source_revision AS declared_revision,
    to_char(d.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS confirmed_at,
    d.review_status,d.confirmed_by,d.reviewed_by
    FROM ${quote?'quotes':'services'} x JOIN providers p ON p.id=x.provider_id
    JOIN users u ON u.id=p.user_id ${quote?'LEFT JOIN':'JOIN'} categories c ON c.id=${quote?'r.category_id':'x.category_id'}
    LEFT JOIN pricing_declarations d ON d.${quote?'quote_id':'service_id'}=x.id
    WHERE x.id=$1 AND ${reviewer?'EXISTS(SELECT 1 FROM users a JOIN user_roles ar ON ar.user_id=a.id JOIN roles role ON role.id=ar.role_id WHERE a.id=$2 AND a.account_status=\'active\' AND role.code=\'admin\')':provider?'p.user_id=$2':quote?"r.customer_id=$2 AND EXISTS(SELECT 1 FROM users a JOIN user_roles ar ON ar.user_id=a.id JOIN roles role ON role.id=ar.role_id WHERE a.id=$2 AND a.account_status='active' AND role.code='customer')":"x.status='active' AND EXISTS(SELECT 1 FROM users a WHERE a.id=$2 AND a.account_status='active')"}
    AND u.account_status='active' AND p.operational_status='active'
    AND p.verification_status NOT IN ('rejected','suspended') AND ${quote?'(c.is_active OR r.category_id IS NULL)':'c.is_active'}
    AND EXISTS(SELECT 1 FROM user_roles ur JOIN roles role ON role.id=ur.role_id WHERE ur.user_id=p.user_id AND role.code='provider')
    ${lock?'FOR UPDATE OF x,p'+(quote?' FOR SHARE OF r':''):''}`;
  // Quotes use amount_minor; requests join must precede the category join.
  const sql=quote?text.replace('x.price_minor','x.amount_minor').replace('JOIN users u',
    'JOIN service_requests r ON r.id=x.service_request_id JOIN users u'):text;
  const result=await client.query(sql,[id,userId]);
  if(result.rows.length!==1)fail();
  const row=result.rows[0];
  if(lock&&quote&&row.service_id){
    const service=await client.query("SELECT id FROM services WHERE id=$1 AND provider_id=$2 AND category_id=$3 AND status='active' FOR SHARE",
      [row.service_id,row.provider_id,row.category_id]);
    if(service.rows.length!==1)row.service_eligible=false;
  }
  return row;
}
function currentDeclaration(row){
  const parsed=declarationSchema.safeParse(row.details);
  return parsed.success&&row.declared_amount_minor===row.amount_minor&&row.declared_currency===row.currency
    &&row.declared_category_id===row.category_id&&row.declared_revision===row.source_revision
    &&parsed.data.currency.code===row.currency?parsed.data:null;
}
async function declare(kind,row,userId,details,client){
  declarationSchema.parse(details);
  const column=kind==='service'?'service_id':'quote_id',table=kind==='service'?'services':'quotes';
  // Bump source revision with every declaration/review so cohort commitments
  // change even when the amount does not. Caller holds the source/provider locks.
  const updated=(await client.query(`UPDATE ${table} SET updated_at=clock_timestamp() WHERE id=$1 RETURNING ${revision(table)} AS revision`,[row.id])).rows[0];
  return (await client.query(`INSERT INTO pricing_declarations(${column},category_id,amount_minor,currency,source_revision,details,confirmed_by)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(${column}) DO UPDATE SET id=gen_random_uuid(),
    category_id=EXCLUDED.category_id,amount_minor=EXCLUDED.amount_minor,currency=EXCLUDED.currency,
    source_revision=EXCLUDED.source_revision,details=EXCLUDED.details,confirmed_by=EXCLUDED.confirmed_by,
    confirmed_at=clock_timestamp(),review_status='pending',reviewed_by=NULL,reviewed_at=NULL,review_reference=NULL
    RETURNING id,source_revision,confirmed_at,review_status`,[row.id,row.category_id,row.amount_minor,row.currency,updated.revision,details,userId])).rows[0];
}
async function review(kind,row,userId,input,client){
  const table=kind==='service'?'services':'quotes';
  const updated=(await client.query(`UPDATE ${table} SET updated_at=clock_timestamp() WHERE id=$1 RETURNING ${revision(table)} AS revision`,[row.id])).rows[0];
  return (await client.query(`UPDATE pricing_declarations SET source_revision=$2,review_status=$3,
    reviewed_by=$4,reviewed_at=clock_timestamp(),review_reference=$5 WHERE id=$1 RETURNING id,source_revision,review_status`,
    [row.declaration_id,updated.revision,input.status,userId,input.reference])).rows[0];
}
module.exports={readSource,currentDeclaration,declare,review,revision};
