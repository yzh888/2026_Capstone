import unittest
from datetime import date, timedelta
from unittest.mock import patch

from demand_forecasting.forecast import Observation, catalogue, forecast


class DemandForecastTest(unittest.TestCase):
    def test_catalogue_exposes_supported_turkish_proxy_categories(self):
        result = catalogue()
        self.assertIn("Şahinbey", result["regions"])
        self.assertIn("plumbing", result["supportedCategories"])
        self.assertNotIn("locksmith", result["supportedCategories"])

    def test_forecast_is_bounded_and_explains_proxy_status(self):
        result = forecast("plumbing", "Şahinbey", 7)
        self.assertEqual(len(result["history"]), 28)
        self.assertEqual(len(result["forecast"]), 7)
        self.assertTrue(result["model"]["isProxy"])
        self.assertTrue(all(point["low"] <= point["predicted"] <= point["high"] for point in result["forecast"]))

    def test_unsupported_category_is_not_reported_as_zero_demand(self):
        with self.assertRaisesRegex(ValueError, "no defensible observations"):
            forecast("locksmith", None, 7)

    def test_14_and_30_day_forecasts_do_not_treat_future_dates_as_zero(self):
        start = date(2025, 1, 1)
        observations = tuple(
            Observation(
                day=start + timedelta(days=offset),
                category="plumbing",
                region="Test Region",
                count=4,
            )
            for offset in range(56)
        )

        with patch("demand_forecasting.forecast.load_observations", return_value=observations):
            for horizon in (14, 30):
                with self.subTest(horizon=horizon):
                    result = forecast("plumbing", "Test Region", horizon)
                    self.assertEqual(len(result["forecast"]), horizon)
                    self.assertTrue(
                        all(
                            point["predicted"] == 4
                            and point["low"] == 4
                            and point["high"] == 4
                            for point in result["forecast"]
                        )
                    )


if __name__ == "__main__":
    unittest.main()
