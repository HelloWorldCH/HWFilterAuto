namespace HWFilterAuto.Core.Pricing;

/// <summary>A price from poe.ninja's currency exchange (stackable items: currency, essences, runes, omens...).</summary>
public sealed record ExchangePrice(string Name, string Category, double Divine, double VolumeDivine);

/// <summary>A price from poe.ninja's item listings (uniques, precursor tablets).</summary>
public sealed record ListingPrice(string Name, string BaseType, string Category, double Divine, int Listings, bool Corrupted);

/// <summary>Everything fetched from poe.ninja for one league.</summary>
public sealed class PriceBook
{
    public required string League { get; init; }

    public required Rates Rates { get; init; }

    public required DateTimeOffset FetchedAt { get; init; }

    public List<ExchangePrice> Exchange { get; init; } = [];

    public List<ListingPrice> Listings { get; init; } = [];

    /// <summary>Categories that could not be fetched, with the reason.</summary>
    public List<string> Warnings { get; init; } = [];

    /// <summary>
    /// Turns the raw prices into the two lookups the tiering uses: item name to value, and
    /// unique base type to the value of its most expensive unique. An exchange price backed by fewer
    /// than <paramref name="minTraded"/> items traded goes to <see cref="ResolvedPrices.Thin"/> instead:
    /// one or two trades at a silly price would otherwise give a cheap item the Divine Orb look.
    /// </summary>
    public ResolvedPrices Resolve(int minListings, double minTraded = 0)
    {
        var items = new Dictionary<string, PricedItem>(StringComparer.Ordinal);
        var thin = new Dictionary<string, PricedItem>(StringComparer.Ordinal);
        foreach (var price in Exchange)
        {
            if (price.Divine <= 0)
                continue;
            var traded = price.VolumeDivine / price.Divine;
            Keep(traded < minTraded ? thin : items, new PricedItem(price.Name, price.Divine, price.Category, price.Name, traded));
        }

        var uniqueBases = new Dictionary<string, PricedItem>(StringComparer.Ordinal);
        foreach (var price in Listings)
        {
            if (price.Divine <= 0 || price.Corrupted || price.Listings < minListings)
                continue;

            if (price.Category == PoeNinjaClient.PrecursorTablets)
                Keep(items, new PricedItem(price.BaseType, price.Divine, price.Category, price.BaseType));
            else
                Keep(uniqueBases, new PricedItem(price.BaseType, price.Divine, price.Category, price.Name));
        }

        // A name with a trusted price in one category is not thin because of another.
        foreach (var key in items.Keys)
            thin.Remove(key);
        return new ResolvedPrices(Rates, items, uniqueBases) { Thin = thin };
    }

    private static void Keep(Dictionary<string, PricedItem> map, PricedItem item)
    {
        if (!map.TryGetValue(item.Key, out var existing) || existing.Divine < item.Divine)
            map[item.Key] = item;
    }
}

/// <summary>
/// One value used for tiering. <see cref="Source"/> names the item the value came from:
/// for a unique base type it is the unique that made the base worth this much.
/// </summary>
/// <param name="Traded">Exchange items only: about how many were traded (poe.ninja volume / price).</param>
public sealed record PricedItem(string Key, double Divine, string Category, string Source, double? Traded = null);

public sealed record ResolvedPrices(
    Rates Rates,
    IReadOnlyDictionary<string, PricedItem> Items,
    IReadOnlyDictionary<string, PricedItem> UniqueBases)
{
    /// <summary>Exchange prices with too few trades to trust: the item keeps its template tier.</summary>
    public IReadOnlyDictionary<string, PricedItem> Thin { get; init; } = new Dictionary<string, PricedItem>();
}
