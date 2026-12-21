using System.Net;
using System.Text.Json;

namespace HWFilterAuto.Core.Pricing;

public sealed record LeagueInfo(string Name, string DisplayName, bool Hardcore, bool Indexed, bool Old)
{
    public override string ToString() => Old ? $"{DisplayName} (ลีคเก่า)" : DisplayName;
}

/// <summary>Reads Path of Exile 2 prices from poe.ninja's public JSON API (no login needed).</summary>
public sealed class PoeNinjaClient : IDisposable
{
    public const string PrecursorTablets = "PrecursorTablets";

    private const string BaseUrl = "https://poe.ninja/poe2/api/";

    /// <summary>Stackable items, priced on poe.ninja's currency exchange.</summary>
    public static readonly string[] ExchangeTypes =
    [
        "Currency", "Fragments", "Abyss", "LineageSupportGems", "Essences", "SoulCores", "Idols", "Runes",
        "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks",
    ];

    /// <summary>Items priced from trade listings.</summary>
    public static readonly string[] ListingTypes =
    [
        "UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels",
        "UniqueRelics", "UniqueTablets", PrecursorTablets,
    ];

    private readonly HttpClient _http;

    public PoeNinjaClient(HttpMessageHandler? handler = null)
    {
        _http = handler is null
            ? new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.All })
            : new HttpClient(handler);
        _http.BaseAddress = new Uri(BaseUrl);
        _http.Timeout = TimeSpan.FromSeconds(30);
        var version = typeof(PoeNinjaClient).Assembly.GetName().Version;
        _http.DefaultRequestHeaders.UserAgent.ParseAdd($"HWFilterAuto/{version?.ToString(3) ?? "0"}");
    }

    public async Task<IReadOnlyList<LeagueInfo>> GetLeaguesAsync(CancellationToken ct = default)
    {
        using var doc = await GetJsonAsync("data/index-state", ct).ConfigureAwait(false);
        var result = new List<LeagueInfo>();
        ReadLeagues(doc!.RootElement, "economyLeagues", old: false, result);
        ReadLeagues(doc.RootElement, "oldEconomyLeagues", old: true, result);
        return result;
    }

    public async Task<PriceBook> GetPriceBookAsync(string league, IProgress<string>? progress = null, CancellationToken ct = default)
    {
        var exchange = new List<ExchangePrice>();
        var listings = new List<ListingPrice>();
        var warnings = new List<string>();
        Rates? rates = null;

        var requests = ExchangeTypes.Select(t => (Type: t, Exchange: true))
            .Concat(ListingTypes.Select(t => (Type: t, Exchange: false)))
            .ToList();

        var done = 0;
        using var gate = new SemaphoreSlim(4);
        var tasks = requests.Select(async request =>
        {
            await gate.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                var path = request.Exchange
                    ? $"economy/exchange/current/overview?league={Uri.EscapeDataString(league)}&type={request.Type}"
                    : $"economy/stash/current/item/overview?league={Uri.EscapeDataString(league)}&type={request.Type}";
                using var doc = await GetJsonAsync(path, ct).ConfigureAwait(false);
                lock (exchange)
                {
                    if (doc is null)
                    {
                        // 404: poe.ninja has no such category in this league (Unique Relics today). Nothing to price.
                    }
                    else if (request.Exchange)
                    {
                        var (categoryRates, prices) = ReadExchange(doc.RootElement, request.Type);
                        exchange.AddRange(prices);
                        if (request.Type == "Currency")
                            rates = categoryRates;
                        else
                            rates ??= categoryRates;
                    }
                    else
                    {
                        listings.AddRange(ReadListings(doc.RootElement, request.Type));
                    }
                    done++;
                    progress?.Report($"ดึงราคา {done}/{requests.Count}: {request.Type}");
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                // One category failing (timeout, changed JSON) must not stop the others.
                lock (exchange)
                    warnings.Add($"{request.Type}: {ex.Message}");
            }
            finally
            {
                gate.Release();
            }
        });
        await Task.WhenAll(tasks).ConfigureAwait(false);

        if (rates is null)
            throw new InvalidOperationException($"poe.ninja ไม่มีราคา Currency ของลีค \"{league}\" ({string.Join("; ", warnings)})");

        return new PriceBook
        {
            League = league,
            Rates = rates,
            FetchedAt = DateTimeOffset.Now,
            Exchange = exchange,
            Listings = listings,
            Warnings = warnings,
        };
    }

    /// <summary>Returns null when poe.ninja answers 404 (a category this league does not have).</summary>
    private async Task<JsonDocument?> GetJsonAsync(string path, CancellationToken ct)
    {
        using var response = await _http.GetAsync(path, ct).ConfigureAwait(false);
        if (response.StatusCode == HttpStatusCode.NotFound)
            return null;
        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return await JsonDocument.ParseAsync(stream, cancellationToken: ct).ConfigureAwait(false);
    }

    private static void ReadLeagues(JsonElement root, string property, bool old, List<LeagueInfo> result)
    {
        if (!root.TryGetProperty(property, out var leagues) || leagues.ValueKind != JsonValueKind.Array)
            return;
        foreach (var league in leagues.EnumerateArray())
        {
            var name = league.GetProperty("name").GetString();
            if (string.IsNullOrEmpty(name))
                continue;
            result.Add(new LeagueInfo(
                name,
                league.TryGetProperty("displayName", out var d) ? d.GetString() ?? name : name,
                league.TryGetProperty("hardcore", out var hc) && hc.ValueKind == JsonValueKind.True,
                league.TryGetProperty("indexed", out var ix) && ix.ValueKind == JsonValueKind.True,
                old));
        }
    }

    /// <summary>
    /// Values on poe.ninja are in the league's "primary" currency (Divine Orb in 1.0) and
    /// <c>core.rates</c> says how much of each other currency one primary is worth.
    /// Returns the factor that turns a primary value into Divine Orbs, and the league's rates.
    /// </summary>
    internal static (double DivinePerPrimary, Rates Rates) ReadCore(JsonElement root)
    {
        var core = root.GetProperty("core");
        var primary = core.TryGetProperty("primary", out var p) ? p.GetString() ?? "divine" : "divine";
        var perPrimary = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase) { [primary] = 1 };
        if (core.TryGetProperty("rates", out var rates) && rates.ValueKind == JsonValueKind.Object)
        {
            foreach (var rate in rates.EnumerateObject())
            {
                if (rate.Value.ValueKind == JsonValueKind.Number)
                    perPrimary[rate.Name] = rate.Value.GetDouble();
            }
        }

        if (!perPrimary.TryGetValue("divine", out var divine) || divine <= 0)
            throw new InvalidOperationException("poe.ninja ไม่ได้บอกค่า Divine Orb");
        var chaos = perPrimary.TryGetValue("chaos", out var c) && c > 0 ? c / divine : double.NaN;
        var exalted = perPrimary.TryGetValue("exalted", out var e) && e > 0 ? e / divine : double.NaN;
        return (divine, new Rates(chaos, exalted));
    }

    internal static (Rates Rates, List<ExchangePrice> Prices) ReadExchange(JsonElement root, string category)
    {
        var (divinePerPrimary, rates) = ReadCore(root);
        var names = new Dictionary<string, string>(StringComparer.Ordinal);
        if (root.TryGetProperty("items", out var items))
        {
            foreach (var item in items.EnumerateArray())
            {
                var id = item.GetProperty("id").GetString();
                var name = item.GetProperty("name").GetString();
                if (id is not null && name is not null)
                    names[id] = name;
            }
        }

        var prices = new List<ExchangePrice>();
        foreach (var line in root.GetProperty("lines").EnumerateArray())
        {
            var id = line.GetProperty("id").GetString();
            if (id is null || !names.TryGetValue(id, out var name))
                continue;
            var value = line.TryGetProperty("primaryValue", out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            var volume = line.TryGetProperty("volumePrimaryValue", out var vol) && vol.ValueKind == JsonValueKind.Number ? vol.GetDouble() : 0;
            prices.Add(new ExchangePrice(name, category, value * divinePerPrimary, volume * divinePerPrimary));
        }
        return (rates, prices);
    }

    internal static List<ListingPrice> ReadListings(JsonElement root, string category)
    {
        var (divinePerPrimary, _) = ReadCore(root);
        var prices = new List<ListingPrice>();
        foreach (var line in root.GetProperty("lines").EnumerateArray())
        {
            var name = line.TryGetProperty("name", out var n) ? n.GetString() : null;
            var baseType = line.TryGetProperty("baseType", out var b) ? b.GetString() : null;
            if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(baseType))
                continue;
            var value = line.TryGetProperty("primaryValue", out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            var listings = line.TryGetProperty("listingCount", out var l) && l.ValueKind == JsonValueKind.Number ? l.GetInt32() : 0;
            var corrupted = line.TryGetProperty("corrupted", out var c) && c.ValueKind == JsonValueKind.True;
            prices.Add(new ListingPrice(name, baseType, category, value * divinePerPrimary, listings, corrupted));
        }
        return prices;
    }

    public void Dispose() => _http.Dispose();
}
