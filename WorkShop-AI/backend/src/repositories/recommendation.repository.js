const { getPool } = require('../config/database');

function mapCandidate(row) {
  return {
    serviceId: row.service_id,
    providerId: row.provider_id,
    businessName: row.business_name,
    profileDescription: row.profile_description,
    experienceYears: Number(row.experience_years),
    verificationStatus: row.verification_status,
    ratingAverage: Number(row.rating_average),
    ratingCount: Number(row.rating_count),

    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,

    title: row.title,
    description: row.description,
    skills: row.skills || [],
    priceMinor: Number(row.price_minor),
    currency: row.currency,

    location: {
      locationId: row.location_id,
      countryCode: row.country_code,
      city: row.city,
      district: row.district,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      serviceRadiusKm: Number(row.service_radius_km),
    },

    availability: row.availability_rows || [],
    createdAt: row.created_at,
  };
}

async function findRecommendationCandidates(
  {
    categorySlug,
    latitude,
    longitude,
    radiusKm = null,
    limit = 50,
    currency = null,
  },
  client,
) {
  const sql = `
    SELECT
      s.id AS service_id,
      s.provider_id,
      s.title,
      s.description,
      s.skills,
      s.price_minor,
      s.currency,
      s.created_at,

      CASE
        WHEN approved.submission_id IS NOT NULL
          THEN approved.business_name
        ELSE p.business_name
      END AS business_name,
      CASE
        WHEN approved.submission_id IS NOT NULL
          THEN approved.profile_description
        ELSE p.profile_description
      END AS profile_description,
      CASE
        WHEN approved.submission_id IS NOT NULL
          THEN approved.experience_years
        ELSE p.experience_years
      END AS experience_years,
      p.verification_status,
      p.rating_average,
      p.rating_count,

      c.id AS category_id,
      c.name AS category_name,
      c.slug AS category_slug,

      nearest_area.location_id,
      nearest_area.country_code,
      nearest_area.city,
      nearest_area.district,
      nearest_area.latitude,
      nearest_area.longitude,
      nearest_area.service_radius_km,

      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'dayOfWeek',
              a.day_of_week,
              'startTime',
              to_char(
                a.start_time,
                'HH24:MI'
              ),
              'endTime',
              to_char(
                a.end_time,
                'HH24:MI'
              ),
              'timezone',
              a.timezone
            )
            ORDER BY
              a.day_of_week,
              a.start_time
          )
          FROM availability a
          WHERE
            a.provider_id = p.id
            AND a.is_available = TRUE
        ),
        '[]'::json
      ) AS availability_rows

    FROM services s

    JOIN providers p
      ON p.id = s.provider_id

    JOIN categories c
      ON c.id = s.category_id

    LEFT JOIN LATERAL (
      SELECT
        snapshot.submission_id,
        snapshot.business_name,
        snapshot.profile_description,
        snapshot.experience_years
      FROM provider_verification_submissions submission
      JOIN provider_verification_snapshots snapshot
        ON snapshot.submission_id = submission.id
      WHERE
        submission.provider_id = p.id
        AND submission.status = 'verified'
      ORDER BY
        submission.submitted_at DESC,
        submission.id DESC
      LIMIT 1
    ) approved
      ON TRUE

    JOIN LATERAL (
      SELECT
        matching_area.location_id,
        matching_area.country_code,
        matching_area.city,
        matching_area.district,
        matching_area.latitude,
        matching_area.longitude,
        matching_area.service_radius_km,
        matching_area.distance_km
      FROM (
        SELECT
          psa.location_id,
          psa.radius_km
            AS service_radius_km,
          loc.country_code,
          loc.city,
          loc.district,
          loc.latitude,
          loc.longitude,

          6371 * acos(
            LEAST(
              1,
              GREATEST(
                -1,
                cos(radians($1))
                * cos(
                    radians(
                      loc.latitude
                    )
                  )
                * cos(
                    radians(
                      loc.longitude
                    )
                    - radians($2)
                  )
                + sin(radians($1))
                * sin(
                    radians(
                      loc.latitude
                    )
                  )
              )
            )
          ) AS distance_km

        FROM provider_service_areas psa

        JOIN locations loc
          ON loc.id = psa.location_id

        WHERE
          psa.provider_id = p.id
          AND loc.latitude IS NOT NULL
          AND loc.longitude IS NOT NULL
      ) matching_area

      WHERE
        matching_area.distance_km
          <= matching_area.service_radius_km

        AND (
          $4::double precision IS NULL
          OR matching_area.distance_km
            <= $4::double precision
        )

      ORDER BY
        matching_area.distance_km,
        matching_area.location_id

      LIMIT 1
    ) nearest_area
      ON TRUE

    WHERE
      s.status = 'active'
      AND c.is_active = TRUE
      AND NOT EXISTS (
        WITH RECURSIVE ancestors AS (
          SELECT parent.id, parent.parent_id, parent.is_active
          FROM categories parent
          WHERE parent.id = c.parent_id
          UNION
          SELECT parent.id, parent.parent_id, parent.is_active
          FROM categories parent
          JOIN ancestors child ON child.parent_id = parent.id
        )
        SELECT 1 FROM ancestors WHERE is_active = FALSE
      )
      AND (
        $3::text IS NULL
        OR c.slug = $3
      )
      AND (
        $6::text IS NULL
        OR s.currency = $6::text
      )
      AND p.verification_status
        NOT IN ('rejected', 'suspended')
      AND p.operational_status = 'active'
      AND EXISTS (
        SELECT 1
        FROM users u
        WHERE u.id = p.user_id
          AND u.account_status = 'active'
          AND EXISTS (
            SELECT 1
            FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id
              AND r.code = 'provider'
          )
      )

    ORDER BY
      p.rating_average DESC,
      p.rating_count DESC,
      s.id

    LIMIT $5
  `;

  const result = await (
    client || getPool()
  ).query(sql, [
    latitude,
    longitude,
    categorySlug,
    radiusKm,
    limit,
    currency,
  ]);

  return result.rows.map(mapCandidate);
}

module.exports = {
  findRecommendationCandidates,
};
