using HWFilterAuto.Core.Filter;
using HWFilterAuto.Core.Pricing;

namespace HWFilterAuto.Core.Tiering;

/// <summary>What happened to one item.</summary>
public sealed record TierChange(
    string Type,
    string TypeLabel,
    string Name,
    PricedItem? Price,
    string OldTier,
    string NewTier,
    bool NewShown,
    TierChangeKind Kind)
{
    /// <summary>Whether the written file shows the item; FilterGenerator sets it from a simulation of the whole file.</summary>
    public bool NewShown { get; set; } = NewShown;
}

public enum TierChangeKind
{
    /// <summary>Priced, and moved to another tier.</summary>
    Moved,

    /// <summary>Priced, and already in the right tier.</summary>
    Same,

    /// <summary>No price on poe.ninja: kept where the template had it.</summary>
    NoPrice,

    /// <summary>Left alone: locked by the player, or styled by hand (its own sound) in another block.</summary>
    Locked,

    /// <summary>A price with too few trades behind it: kept where the template had it.</summary>
    ThinVolume,
}

public sealed class RetierResult
{
    public List<TierChange> Changes { get; } = [];

    /// <summary>Priced items the template does not name at all: the filter's "unknown item" rule shows them.</summary>
    public List<PricedItem> NotInTemplate { get; } = [];

    public int Moved => Changes.Count(c => c.Kind == TierChangeKind.Moved);
}

/// <summary>
/// Moves items between the tier blocks of a NeverSink-style filter according to their price.
/// Only the BaseType lists change: every block keeps the colours, sounds and Show/Hide the template gave it.
/// </summary>
public static class Retierer
{
    public static RetierResult Apply(FilterDocument doc, ResolvedPrices prices, TierSettings settings)
    {
        var result = new RetierResult();
        var updates = new Dictionary<FilterBlock, IReadOnlyCollection<string>>();
        var locked = settings.Locked.ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var (type, rule) in settings.Types)
        {
            if (!settings.Profiles.TryGetValue(rule.Profile, out var profile) || profile.Tiers.Count == 0)
                continue;
            var blocks = doc.Blocks.Where(b => b.Type == type).ToList();
            if (blocks.Count == 0)
                continue;
            RetierType(type, rule, profile, blocks, prices, settings, locked, updates, result);
        }

        doc.ApplyBaseTypes(updates);

        var known = doc.AllBaseTypeNames();
        foreach (var item in prices.Items.Values.Concat(prices.UniqueBases.Values))
        {
            if (!known.Contains(item.Key))
                result.NotInTemplate.Add(item);
        }
        result.NotInTemplate.Sort((a, b) => b.Divine.CompareTo(a.Divine));
        return result;
    }

    private static void RetierType(
        string type,
        TypeRule rule,
        TierProfile profile,
        List<FilterBlock> blocks,
        ResolvedPrices prices,
        TierSettings settings,
        HashSet<string> locked,
        Dictionary<FilterBlock, IReadOnlyCollection<string>> updates,
        RetierResult result)
    {
        // The block each tier's items go to. A tier can have extra blocks with the same tag (the
        // Divine Orb has its own block with its own sound inside tier S): the one with the most
        // names is the tier's list, the others are styled by hand and left alone.
        var targets = TierTargets(blocks, profile);
        if (targets.Count == 0)
            return;

        var targetSet = targets.Values.ToHashSet();

        // Names given their own sound in a block outside the tier lists (Mirror, Divine, a belt
        // with a custom sound...) stay exactly where the template put them.
        var handStyled = blocks.Where(b => !targetSet.Contains(b) && b.HasCustomSound)
            .SelectMany(b => b.BaseTypes)
            .ToHashSet(StringComparer.Ordinal);

        var newLists = targets.Values.ToDictionary(b => b, b => new List<string>(b.BaseTypes));
        var tierOf = targets.ToDictionary(t => t.Value, t => t.Key);
        var map = rule.Source == PriceSource.UniqueBases ? prices.UniqueBases : prices.Items;

        var names = targets.Values.SelectMany(b => b.BaseTypes).Distinct(StringComparer.Ordinal).ToList();
        foreach (var name in names)
        {
            var current = targets.Values.Where(b => b.BaseTypes.Contains(name, StringComparer.Ordinal)).ToList();
            var oldTier = string.Join("+", current.Select(b => LabelOf(profile, tierOf[b])));
            var oldShown = current.Count > 0 && current[0].IsShown;

            if (locked.Contains(name) || handStyled.Contains(name))
            {
                result.Changes.Add(new TierChange(type, rule.Label, name, map.GetValueOrDefault(name), oldTier, oldTier, oldShown, TierChangeKind.Locked));
                continue;
            }

            map.TryGetValue(name, out var price);
            if (price is null && rule.Source == PriceSource.Items && prices.Thin.TryGetValue(name, out var thin))
            {
                result.Changes.Add(new TierChange(type, rule.Label, name, thin, oldTier, oldTier, oldShown, TierChangeKind.ThinVolume));
                continue;
            }

            string wanted;
            if (price is not null)
                wanted = ChooseTier(profile, price.Divine, prices.Rates);
            else if (settings.UnpricedToLowest)
                wanted = profile.Tiers[^1].Tier;
            else
            {
                result.Changes.Add(new TierChange(type, rule.Label, name, null, oldTier, oldTier, oldShown, TierChangeKind.NoPrice));
                continue;
            }

            var target = ResolveBlock(profile, targets, wanted);
            var alreadyThere = current.Count == 1 && current[0] == target;
            if (!alreadyThere)
            {
                foreach (var block in current)
                    newLists[block].Remove(name);
                newLists[target].Add(name);
            }

            var newTier = LabelOf(profile, tierOf[target]);
            var kind = alreadyThere ? TierChangeKind.Same : TierChangeKind.Moved;
            result.Changes.Add(new TierChange(type, rule.Label, name, price, oldTier, newTier, target.Action != "Hide", kind));
        }

        foreach (var (block, list) in newLists)
        {
            if (!list.SequenceEqual(block.BaseTypes, StringComparer.Ordinal))
                updates[block] = list;
        }
    }

    /// <summary>For each tier of the profile, the block that holds its list: the one with the most names.</summary>
    public static Dictionary<string, FilterBlock> TierTargets(IEnumerable<FilterBlock> blocks, TierProfile profile)
    {
        var list = blocks.ToList();
        var targets = new Dictionary<string, FilterBlock>(StringComparer.Ordinal);
        foreach (var tier in profile.Tiers)
        {
            var main = list.Where(b => b.Tier == tier.Tier)
                .OrderByDescending(b => b.BaseTypes.Count)
                .ThenBy(b => b.Start)
                .FirstOrDefault();
            if (main is not null)
                targets[tier.Tier] = main;
        }
        return targets;
    }

    /// <summary>
    /// How far under a threshold a price may be and still count: poe.ninja's Chaos Orb price and its
    /// Chaos rate differ a little (0.9998 c for one Chaos Orb), and "1 c" should include the Chaos Orb.
    /// </summary>
    public const double Tolerance = 0.02;

    /// <summary>The highest tier whose minimum the price reaches; the last tier otherwise.</summary>
    public static string ChooseTier(TierProfile profile, double divine, Rates rates)
    {
        foreach (var tier in profile.Tiers)
        {
            if (tier.Min is { } min && divine >= rates.ToDivine(min, tier.Unit) * (1 - Tolerance))
                return tier.Tier;
        }
        return profile.Tiers[^1].Tier;
    }

    /// <summary>
    /// The block for a tier. When the template has no block for it, the next lower tier that has one
    /// is used, and failing that the lowest tier the template has.
    /// </summary>
    private static FilterBlock ResolveBlock(TierProfile profile, Dictionary<string, FilterBlock> targets, string tier)
    {
        var index = profile.Tiers.FindIndex(t => t.Tier == tier);
        for (var i = index; i < profile.Tiers.Count; i++)
        {
            if (targets.TryGetValue(profile.Tiers[i].Tier, out var block))
                return block;
        }
        for (var i = index - 1; i >= 0; i--)
        {
            if (targets.TryGetValue(profile.Tiers[i].Tier, out var block))
                return block;
        }
        throw new InvalidOperationException("No tier block found.");
    }

    public static string LabelOf(TierProfile profile, string tier) =>
        profile.Tiers.FirstOrDefault(t => t.Tier == tier)?.Label is { Length: > 0 } label ? label : tier;
}
