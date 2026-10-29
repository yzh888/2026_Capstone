import csv
import tempfile
import unittest
from datetime import date
from pathlib import Path

from .build_gikom_dataset import (
    CATALOGUE_CATEGORIES,
    REGIONS,
    aggregate_resources,
    category_for_topic,
    each_day,
)
from .validate_dataset import evaluate, load_rows, validate


class GikomDemandDatasetTest(unittest.TestCase):
    def test_topic_mapping_is_precise(self):
        self.assertEqual(category_for_topic("AYDINLATMA TALEBİ / ŞİKAYETİ"), "electrician")
        self.assertEqual(category_for_topic("GENEL ARIZALAR SONUCU OLUŞAN SU KAÇAKLARI"), "plumbing")
        self.assertEqual(category_for_topic("EVDE TEMİZLİK HİZMETLERİ"), "cleaning")
        self.assertEqual(category_for_topic("KLİMA ŞİKAYETİ"), "air-conditioner-maintenance")
        self.assertIsNone(category_for_topic("KİLİT TAŞI / BORDÜR YAPIMI"))
        self.assertIsNone(category_for_topic("ASANSÖR BAKIMI"))

    def test_only_safe_fields_are_aggregated(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "sample.csv"
            with source.open("w", encoding="utf-16", newline="") as handle:
                writer = csv.writer(handle, delimiter="\t")
                writer.writerow((
                    "Kaynak", "Oluşturulma Tarihi", "Konu", "İlçe", "Cinsiyet", "Doğum Tarihi"
                ))
                writer.writerow((
                    "Alo 153", "02.01.2025 09:30", "AYDINLATMA TALEBİ", "Şahinbey", "Kadın", "01.01.1980"
                ))
            resources = [{"name": source.name, "url": "https://example.invalid/sample.csv"}]
            counts, topics, stats = aggregate_resources(
                resources, date(2025, 1, 1), date(2025, 2, 1), Path(directory)
            )
            self.assertEqual(counts[(date(2025, 1, 2), "electrician", "Şahinbey")], 1)
            self.assertEqual(stats["mappedRows"], 1)
            self.assertEqual(topics["electrician"]["AYDINLATMA TALEBİ"], 1)

    def test_complete_catalogue_grid_validates(self):
        rows = []
        for day in each_day(date(2025, 1, 1), date(2025, 3, 1)):
            for category in CATALOGUE_CATEGORIES:
                for region in REGIONS:
                    rows.append({
                        "date": day,
                        "category": category,
                        "region": region,
                        "request_count": 1 if category == "cleaning" else 0,
                    })
        self.assertEqual(
            validate(rows, CATALOGUE_CATEGORIES, REGIONS),
            (date(2025, 1, 1), date(2025, 2, 28)),
        )
        report = evaluate(rows, holdout_days=28)
        self.assertEqual(report["categories"]["locksmith"]["status"], "no_source_observations")

    def test_validator_rejects_accidental_personal_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            dataset = Path(directory) / "unsafe.csv"
            dataset.write_text(
                "date,category,region,request_count,birth_date\n"
                "2025-01-01,cleaning,Şahinbey,1,1980-01-01\n",
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "schema must be exactly"):
                load_rows(dataset)


if __name__ == "__main__":
    unittest.main()
