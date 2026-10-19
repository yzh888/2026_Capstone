// UUID traversal is independent of public provider attributes.
const publicColumns = `s.id AS service_id,s.provider_id,s.category_id,s.title,s.description,s.skills,s.price_minor::text,s.currency,s.updated_at AS service_updated_at,
  c.name AS category_name,c.slug AS category_slug,c.updated_at AS category_updated_at,
  CASE WHEN approved.submission_id IS NOT NULL THEN approved.business_name ELSE p.business_name END AS business_name,
  CASE WHEN approved.submission_id IS NOT NULL THEN approved.profile_description ELSE p.profile_description END AS profile_description,
  CASE WHEN approved.submission_id IS NOT NULL THEN approved.experience_years ELSE p.experience_years END AS experience_years,
  p.verification_status,p.rating_average,p.rating_count,p.updated_at AS provider_updated_at`;

const approvedSnapshotJoin = `LEFT JOIN LATERAL (
  SELECT snapshot.submission_id,snapshot.business_name,snapshot.profile_description,snapshot.experience_years
  FROM provider_verification_submissions submission
  JOIN provider_verification_snapshots snapshot ON snapshot.submission_id=submission.id
  WHERE submission.provider_id=p.id AND submission.status='verified'
  ORDER BY submission.submitted_at DESC,submission.id DESC
  LIMIT 1
) approved ON TRUE`;

const hardRules = `s.status='active' AND c.is_active
  AND NOT EXISTS (
    WITH RECURSIVE ancestors AS (
      SELECT parent.id,parent.parent_id,parent.is_active
      FROM categories parent WHERE parent.id=c.parent_id
      UNION
      SELECT parent.id,parent.parent_id,parent.is_active
      FROM categories parent JOIN ancestors child ON child.parent_id=parent.id
    )
    SELECT 1 FROM ancestors WHERE is_active=FALSE
  )
  AND u.account_status='active'
  AND p.operational_status='active'
  AND p.verification_status NOT IN ('rejected','suspended')
  AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code='provider')`;

function literalLike(text) {
  return text === null
    ? null
    : '%' + text.replace(/[\\%_]/g, '\\$&') + '%';
}

function createProviderEvidenceRepository() {
  return {
    async search(
      {
        categories,
        verified,
        location,
        query,
        after,
        limit,
        observedOnly = null,
      },
      client,
    ) {
      return (await client.query(`
        SELECT ${publicColumns},a.id AS area_id,a.location_id,a.radius_km::float8,
          l.country_code,l.city,l.district,l.latitude::float8 AS area_latitude,l.longitude::float8 AS area_longitude,
          l.updated_at AS area_location_updated_at,a.distance_km
        FROM services s JOIN categories c ON c.id=s.category_id JOIN providers p ON p.id=s.provider_id
        JOIN users u ON u.id=p.user_id
        ${approvedSnapshotJoin}
        JOIN LATERAL (
          SELECT covered.* FROM (
            SELECT psa.id,psa.location_id,psa.radius_km,
              6371.0088 * 2 * asin(sqrt(least(1.0,greatest(0.0,
                power(sin(radians(loc.latitude::float8-$3)/2),2)
                + cos(radians($3))*cos(radians(loc.latitude::float8))
                * power(sin(radians(loc.longitude::float8-$4)/2),2))))) AS distance_km
            FROM provider_service_areas psa JOIN locations loc ON loc.id=psa.location_id
            WHERE psa.provider_id=p.id AND loc.latitude IS NOT NULL AND loc.longitude IS NOT NULL
          ) covered WHERE covered.distance_km<=covered.radius_km
          ORDER BY covered.distance_km,covered.id LIMIT 1
        ) a ON TRUE JOIN locations l ON l.id=a.location_id
        WHERE ${hardRules} AND s.category_id=ANY($1::uuid[]) AND (NOT $2::boolean OR p.verification_status='verified')
          AND ($5::text IS NULL OR s.title ILIKE $5 ESCAPE E'\\\\' OR s.description ILIKE $5 ESCAPE E'\\\\'
            OR EXISTS (SELECT 1 FROM unnest(s.skills) skill WHERE skill ILIKE $5 ESCAPE E'\\\\'))
          AND ($6::uuid IS NULL OR (p.id,s.id)>($6::uuid,$7::uuid))
          AND ($9::text[] IS NULL OR (p.id::text || ':' || s.id::text)=ANY($9::text[]))
        ORDER BY p.id,s.id LIMIT $8`,
      [
        categories,
        verified,
        location.latitude,
        location.longitude,
        literalLike(query),
        after?.[0] || null,
        after?.[1] || null,
        limit + 1,
        observedOnly,
      ])).rows;
    },

    async details(providerIds, serviceIds, state, location, client) {
      return (await client.query(`
        SELECT ${publicColumns}
        FROM services s JOIN categories c ON c.id=s.category_id JOIN providers p ON p.id=s.provider_id
        JOIN users u ON u.id=p.user_id
        ${approvedSnapshotJoin}
        WHERE ${hardRules}
        AND p.id=ANY($1::uuid[]) AND s.id=ANY($2::uuid[]) AND s.category_id=ANY($3::uuid[])
        AND (NOT $4::boolean OR p.verification_status='verified')
        AND EXISTS (SELECT 1 FROM provider_service_areas area JOIN locations loc ON loc.id=area.location_id
          WHERE area.provider_id=p.id AND loc.latitude IS NOT NULL AND loc.longitude IS NOT NULL
          AND 6371.0088*2*asin(sqrt(least(1.0,greatest(0.0,
            power(sin(radians(loc.latitude::float8-$5)/2),2)+cos(radians($5))*cos(radians(loc.latitude::float8))
            *power(sin(radians(loc.longitude::float8-$6)/2),2)))))<=area.radius_km)
        ORDER BY p.id,s.id`,
      [
        providerIds,
        serviceIds,
        state.category_ids,
        state.verified_only,
        location.latitude,
        location.longitude,
      ])).rows;
    },
  };
}

module.exports = {
  createProviderEvidenceRepository,
  literalLike,
};
