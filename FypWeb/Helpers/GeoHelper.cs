using Fyp_Backend.Models;

namespace FypWeb.Helpers
{
    /// <summary>
    /// Geo utilities ported verbatim from the original API's DashboardController.
    /// The core business rule is unchanged:
    ///   - Client inside the worker's radius  => "Part-Time" (must pick a time slot)
    ///   - Client outside it / missing coords => "Full-Time" (live-in / residence)
    /// </summary>
    public static class GeoHelper
    {
        private static double ToRadians(double val) => (Math.PI / 180.0) * val;

        /// <summary>
        /// The existing schema stores a free-form address rather than a separate
        /// city. Match the mobile display convention and use its last segment.
        /// </summary>
        public static string? CityFromAddress(string? address)
        {
            if (string.IsNullOrWhiteSpace(address)) return null;
            var parts = address.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (parts.Length == 0) return null;
            var city = parts[^1].Trim();
            if (city.Length is < 2 or > 100 || city.Equals("N/A", StringComparison.OrdinalIgnoreCase)) return null;
            return city;
        }

        // Free-text addresses mean the same city is written many ways ("rwp",
        // "Pindi", "Rawalpindi"). Matching the literal string alone hid workers
        // from their own city — the client's address says "Rawalpindi" while the
        // worker wrote "rwp" — so a city search expands to its known aliases.
        private static readonly Dictionary<string, string[]> CityAliases = new(StringComparer.OrdinalIgnoreCase)
        {
            ["rawalpindi"] = new[] { "Rawalpindi", "rwp", "pindi" },
            ["islamabad"] = new[] { "Islamabad", "isb" },
            ["lahore"] = new[] { "Lahore", "lhr" },
            ["karachi"] = new[] { "Karachi", "khi" },
            ["faisalabad"] = new[] { "Faisalabad", "fsd" },
            ["peshawar"] = new[] { "Peshawar", "psh" },
            ["multan"] = new[] { "Multan" },
            ["quetta"] = new[] { "Quetta" },
            ["gujranwala"] = new[] { "Gujranwala", "grw" },
            ["sialkot"] = new[] { "Sialkot", "skt" },
            ["hyderabad"] = new[] { "Hyderabad", "hyd" }
        };

        /// <summary>
        /// Every spelling a stored address may use for the given city, e.g.
        /// "Rawalpindi" → {"Rawalpindi", "rwp", "pindi"} and "rwp" → the same set.
        /// Unknown cities simply match themselves.
        /// </summary>
        public static IReadOnlyList<string> CityMatchTerms(string? city)
        {
            if (string.IsNullOrWhiteSpace(city)) return Array.Empty<string>();
            var key = city.Trim();
            var terms = CityAliases.TryGetValue(key, out var byName)
                ? byName
                : CityAliases.FirstOrDefault(pair => pair.Value.Any(v =>
                      string.Equals(v, key, StringComparison.OrdinalIgnoreCase))) is { Value: { } known }
                        ? known
                        : new[] { key };

            // Worker.Address is a legacy `text` column: SQL Server refuses
            // LOWER()/CAST on it, so case-insensitivity would otherwise depend on
            // the database collation. Sending the lower-cased spelling as an extra
            // LIKE term keeps matching working on case-sensitive collations and on
            // hand-typed rows such as "islamabad".
            return terms
                .SelectMany(t => new[] { t, t.ToLowerInvariant() })
                .Distinct(StringComparer.Ordinal)
                .ToArray();
        }

        public static double CalculateHaversineDistance(double lat1, double lon1, double lat2, double lon2)
        {
            const double R = 6371.0; // Earth radius in kilometers
            double dLat = ToRadians(lat2 - lat1);
            double dLon = ToRadians(lon2 - lon1);

            double a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                       Math.Cos(ToRadians(lat1)) * Math.Cos(ToRadians(lat2)) *
                       Math.Sin(dLon / 2) * Math.Sin(dLon / 2);

            double c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
            return R * c;
        }

        public static string ClassifyJobType(Client? client, Worker? worker)
        {
            if (client == null || worker == null ||
                !client.Latitude.HasValue || !client.Longitude.HasValue ||
                !worker.Latitude.HasValue || !worker.Longitude.HasValue)
            {
                return "Full-Time";
            }

            double distanceKm = CalculateHaversineDistance(
                Convert.ToDouble(client.Latitude.Value), Convert.ToDouble(client.Longitude.Value),
                Convert.ToDouble(worker.Latitude.Value), Convert.ToDouble(worker.Longitude.Value));

            double workerRadius = worker.Radius > 0 ? worker.Radius : 5.0;

            return distanceKm <= workerRadius ? "Part-Time" : "Full-Time";
        }
    }
}
