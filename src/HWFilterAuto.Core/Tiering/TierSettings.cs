using HWFilterAuto.Core.Pricing;

namespace HWFilterAuto.Core.Tiering;

/// <summary>One tier of a profile: items worth at least <see cref="Min"/> go here. The last tier has no minimum.</summary>
public sealed class TierRule
{
    public string Tier { get; set; } = "";

    /// <summary>Text shown in the program for this tier (S, A, T1...).</summary>
    public string Label { get; set; } = "";

    public double? Min { get; set; }

    public CurrencyUnit Unit { get; set; } = CurrencyUnit.Divine;
}

/// <summary>An ordered list of tiers, most valuable first, shared by several kinds of item.</summary>
public sealed class TierProfile
{
    public List<TierRule> Tiers { get; set; } = [];
}

public enum PriceSource
{
    /// <summary>Look up the item by name (currency, essences, runes, omens, fragments...).</summary>
    Items,

    /// <summary>Look up the base type, valued by its most expensive unique.</summary>
    UniqueBases,
}

/// <summary>How the blocks of one NeverSink <c>$type</c> are tiered.</summary>
public sealed class TypeRule
{
    public string Profile { get; set; } = "";

    public PriceSource Source { get; set; } = PriceSource.Items;

    /// <summary>Name shown in the program for this kind of item.</summary>
    public string Label { get; set; } = "";
}

public sealed class TierSettings
{
    public const string GeneralProfile = "general";
    public const string UniquesProfile = "uniques";

    public Dictionary<string, TierProfile> Profiles { get; set; } = [];

    /// <summary>NeverSink <c>$type</c> tag to how it is tiered. Types not listed are left as the template has them.</summary>
    public Dictionary<string, TypeRule> Types { get; set; } = [];

    /// <summary>A unique (or precursor tablet) price counts only with at least this many listings: fewer is often a fake price.</summary>
    public int MinListings { get; set; } = 5;

    /// <summary>
    /// An exchange price (currency, runes, omens...) counts only when about this many items were traded:
    /// fewer is often one odd trade. Such an item keeps its template tier.
    /// </summary>
    public double MinTraded { get; set; } = 3;

    /// <summary>When true, a tiered item with no price on poe.ninja goes to the lowest tier instead of keeping its template tier.</summary>
    public bool UnpricedToLowest { get; set; }

    /// <summary>Item names never moved, whatever their price.</summary>
    public List<string> Locked { get; set; } = [];

    /// <summary>An item worth at least this much that the filter would hide is reported.</summary>
    public double HiddenWarnMin { get; set; } = 5;

    public CurrencyUnit HiddenWarnUnit { get; set; } = CurrencyUnit.Chaos;

    /// <summary>Add a Show block at the top of the filter for those items (the safety net).</summary>
    public bool RescueHidden { get; set; } = true;

    public static TierSettings CreateDefault()
    {
        var settings = new TierSettings
        {
            Profiles =
            {
                [GeneralProfile] = new TierProfile
                {
                    Tiers =
                    [
                        new() { Tier = "s", Label = "S", Min = 1, Unit = CurrencyUnit.Divine },
                        new() { Tier = "a", Label = "A", Min = 5, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "b", Label = "B", Min = 1, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "c", Label = "C", Min = 5, Unit = CurrencyUnit.Exalted },
                        new() { Tier = "d", Label = "D", Min = 2, Unit = CurrencyUnit.Exalted },
                        new() { Tier = "e", Label = "E" },
                    ],
                },
                [UniquesProfile] = new TierProfile
                {
                    Tiers =
                    [
                        new() { Tier = "t1", Label = "T1", Min = 1, Unit = CurrencyUnit.Divine },
                        new() { Tier = "t2", Label = "T2", Min = 5, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "t3", Label = "T3", Min = 1, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "hideable", Label = "T4" },
                    ],
                },
            },
        };
        settings.AddMissingTypes();
        return settings;
    }

    /// <summary>The kinds of item the program tiers by default; added to saved settings that predate them.</summary>
    public static IReadOnlyDictionary<string, TypeRule> DefaultTypes { get; } = new Dictionary<string, TypeRule>
    {
        ["currency"] = new() { Profile = GeneralProfile, Label = "Currency" },
        ["currency->emotions"] = new() { Profile = GeneralProfile, Label = "Liquid Emotions" },
        ["currency->catalysts"] = new() { Profile = GeneralProfile, Label = "Catalysts" },
        ["currency->essence"] = new() { Profile = GeneralProfile, Label = "Essences" },
        ["currency->omen"] = new() { Profile = GeneralProfile, Label = "Omens" },
        ["sockets->general"] = new() { Profile = GeneralProfile, Label = "Runes / Soul Cores / Idols" },
        ["gems->lineage"] = new() { Profile = GeneralProfile, Label = "Lineage Gems" },
        ["fragments->generic"] = new() { Profile = GeneralProfile, Label = "Fragments / Tablets" },
        ["xenotiering"] = new() { Profile = GeneralProfile, Label = "Forgemarks" },
        ["uniques"] = new() { Profile = UniquesProfile, Source = PriceSource.UniqueBases, Label = "Uniques" },
    };

    public void AddMissingTypes()
    {
        foreach (var (type, rule) in DefaultTypes)
        {
            if (!Types.ContainsKey(type))
                Types[type] = new TypeRule { Profile = rule.Profile, Source = rule.Source, Label = rule.Label };
        }
    }
}
