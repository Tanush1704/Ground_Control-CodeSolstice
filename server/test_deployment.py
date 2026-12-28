import unittest

from server.settings import allowed_origins


class CorsSettingsTest(unittest.TestCase):
    def test_empty_configuration_needs_no_cross_origin_access(self):
        self.assertEqual(allowed_origins(""), [])

    def test_exact_origins_are_trimmed_and_deduplicated(self):
        value = "https://one.example.com/, https://two.example.com, https://one.example.com"
        self.assertEqual(allowed_origins(value), ["https://one.example.com", "https://two.example.com"])

    def test_wildcards_paths_and_credentials_are_rejected(self):
        for value in ("*", "https://*.example.com", "https://one.example.com/api", "https://admin@one.example.com"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    allowed_origins(value)
