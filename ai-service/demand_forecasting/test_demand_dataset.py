import unittest
from datetime import date
from pathlib import Path

from .build_nyc_311_dataset import CATEGORY_COMPLAINT_TYPES, REGIONS, build_query, each_day
from .validate_dataset import evaluate, validate


class DemandDatasetTest(unittest.TestCase):
    def test_query_uses_aggregates_and_excludes_personal_fields(self):
        query = build_query("plumbing", date(2024, 1, 1), date(2024, 2, 1))
        self.assertIn("count%28%2A%29", query)
        self.assertNotIn("incident_address", query)
        self.assertNotIn("street_name", query)

    def test_complete_grid_validates_and_baseline_runs(self):
        rows = []
        for day in each_day(date(2024, 1, 1), date(2024, 5, 1)):
            for category in CATEGORY_COMPLAINT_TYPES:
                for region in REGIONS:
                    rows.append({
                        "date": day,
                        "category": category,
                        "region": region,
                        "request_count": (day.weekday() + len(category) + len(region)) % 9,
                    })
        self.assertEqual(validate(rows), (date(2024, 1, 1), date(2024, 4, 30)))
        report = evaluate(rows, holdout_days=30)
        self.assertEqual(set(report["categories"]), set(CATEGORY_COMPLAINT_TYPES))


if __name__ == "__main__":
    unittest.main()
