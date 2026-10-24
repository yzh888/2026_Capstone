import unittest

from demand_forecasting.forecast import catalogue, forecast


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


if __name__ == "__main__":
    unittest.main()
