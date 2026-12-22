using System.Globalization;
using System.Text.RegularExpressions;
using HWFilterAuto.Core.Filter;
using HWFilterAuto.Core.Pricing;

namespace HWFilterAuto.Core.Tiering;

public enum HiddenReason
{
    /// <summary>A block of the item's own section, set to Hide.</summary>
    OwnBlock,

    /// <summary>A block from elsewhere in the filter that comes first.</summary>
    OtherBlock,
}

/// <summary>A valuable item the filter would hide. Block indexes are those before the safety blocks went in.</summary>
public sealed record HiddenItem(
    string Name,
    Rarity Rarity,
    string TypeLabel,
    PricedItem Price,
    FilterBlock HiddenBy,
    string HiddenByHeader,
    HiddenReason Reason,
    FilterBlock RescueBlock,
    string RescueTier);

/// <summary>What the program tells the player about a hidden valuable item, once the file is written.</summary>
/// <param name="HiddenByLine">1-based line of the hiding block in the written file.</param>
/// <param name="Rescued">The written file shows it (a safety block catches it first).</param>
public sealed record HiddenReport(
    string Name,
    Rarity Rarity,
    string TypeLabel,
    PricedItem Price,
    int HiddenByLine,
    string HiddenByHeader,
    HiddenReason Reason,
    string RescueTier,
    bool Rescued);

/// <summary>
/// Finds valuable items the finished filter would hide, and builds the "safety" blocks that show them
/// anyway. Port of web/src/core/audit.ts: keep the two in step.
/// </summary>
public static partial class HiddenAudit
{
    public static string WarnLabel(TierSettings settings) =>
        settings.HiddenWarnMin.ToString("0.##", CultureInfo.InvariantCulture) + " " + Rates.ShortName(settings.HiddenWarnUnit);

    /// <summary>Every priced item the filter names that is worth at least the warning price and would be hidden.</summary>
    public static List<HiddenItem> FindHiddenValuables(FilterDocument doc, ResolvedPrices prices, TierSettings settings)
    {
        var classes = FilterSimulator.BuildClassIndex(doc, settings.Types.Keys.ToHashSet(StringComparer.Ordinal));
        var simulator = new FilterSimulator(doc);
        var known = doc.AllBaseTypeNames();
        var minDivine = prices.Rates.ToDivine(settings.HiddenWarnMin, settings.HiddenWarnUnit) * (1 - Retierer.Tolerance);
        var found = new List<HiddenItem>();

        foreach (var (map, rarity) in new[] { (prices.Items, Rarity.Normal), (prices.UniqueBases, Rarity.Unique) })
        {
            foreach (var price in map.Values)
            {
                if (price.Divine < minDivine || !known.Contains(price.Key))
                    continue;
                var decision = simulator.Decide(new SimItem(price.Key, classes(price.Key), rarity));
                if (decision.Shown || decision.Block is null)
                    continue;

                var hiddenBy = decision.Block;
                var home = HomeType(doc, settings, price.Key, rarity, hiddenBy);
                var (rescueBlock, rescueTier) = RescueFor(doc, settings, home, price.Divine, prices.Rates, hiddenBy);
                found.Add(new HiddenItem(
                    price.Key,
                    rarity,
                    home is not null ? settings.Types[home].Label : "อื่นๆ",
                    price,
                    hiddenBy,
                    doc.Lines[hiddenBy.Start].Trim(),
                    home is not null && hiddenBy.Type == home && hiddenBy.BaseTypes.Contains(price.Key)
                        ? HiddenReason.OwnBlock
                        : HiddenReason.OtherBlock,
                    rescueBlock,
                    rescueTier));
            }
        }

        // Most valuable first, then by name and rarity, so the file never depends on poe.ninja's answer order.
        return found.OrderByDescending(h => h.Price.Divine)
            .ThenBy(h => h.Name, StringComparer.Ordinal)
            .ThenBy(h => h.Rarity.ToString(), StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>
    /// Show blocks for the hidden items, one per copied block, to go at the very top of the file so they
    /// win over every other block. Wrapped in markers: the next run removes them before it starts.
    /// </summary>
    public static List<string> BuildSafetyLines(FilterDocument doc, IReadOnlyList<HiddenItem> hidden, TierSettings settings)
    {
        var groups = new List<(FilterBlock Block, List<HiddenItem> Items)>();
        foreach (var item in hidden)
        {
            var index = groups.FindIndex(g => g.Block == item.RescueBlock);
            if (index >= 0)
                groups[index].Items.Add(item);
            else
                groups.Add((item.RescueBlock, [item]));
        }

        var lines = new List<string>
        {
            $"{FilterDocument.SafetyStart} Items worth at least {WarnLabel(settings)} that the rest of this filter would hide: they are shown here first.",
        };
        foreach (var (block, items) in groups)
        {
            var conditions = new List<string>();
            var actions = new List<string>();
            for (var k = block.Start + 1; k < block.End; k++)
            {
                var line = (block.Commented ? FilterDocument.Uncomment(doc.Lines[k]) : doc.Lines[k]).Trim();
                if (line.Length == 0 || line.StartsWith('#') || BaseTypeLine().IsMatch(line) || ContinueLine().IsMatch(line))
                    continue;
                (FilterSimulator.IsActionLine(line) ? actions : conditions).Add("\t" + line);
            }
            lines.Add($"Show # HWFilterAuto safety: {items[0].TypeLabel} {items[0].RescueTier}".TrimEnd());
            lines.AddRange(conditions);
            lines.Add("\t" + FilterDocument.FormatBaseType(items.Select(i => i.Name)));
            lines.AddRange(actions);
            lines.Add("");
        }
        lines.Add(FilterDocument.SafetyEnd);
        lines.Add("");
        return lines;
    }

    /// <summary>The tiered section this item belongs to: the hiding block's own, else the first that names it.</summary>
    private static string? HomeType(FilterDocument doc, TierSettings settings, string name, Rarity rarity, FilterBlock hiddenBy)
    {
        var wantedSource = rarity == Rarity.Unique ? PriceSource.UniqueBases : PriceSource.Items;
        var candidates = settings.Types
            .Where(t => t.Value.Source == wantedSource && doc.Blocks.Any(b => b.Type == t.Key && b.BaseTypes.Contains(name)))
            .Select(t => t.Key)
            .ToList();
        if (hiddenBy.Type is not null && candidates.Contains(hiddenBy.Type))
            return hiddenBy.Type;
        return candidates.FirstOrDefault();
    }

    /// <summary>
    /// The block a safety block copies: the tier the price deserves, or the nearest more valuable tier that
    /// is shown when that one is set to Hide, or a less valuable shown one. An item outside the tiered
    /// sections copies the block that hides it.
    /// </summary>
    private static (FilterBlock Block, string Label) RescueFor(
        FilterDocument doc, TierSettings settings, string? home, double divine, Rates rates, FilterBlock hiddenBy)
    {
        if (home is not null
            && settings.Profiles.TryGetValue(settings.Types[home].Profile, out var profile)
            && profile.Tiers.Count > 0)
        {
            var targets = Retierer.TierTargets(doc.Blocks.Where(b => b.Type == home), profile);
            var wanted = profile.Tiers.FindIndex(t => t.Tier == Retierer.ChooseTier(profile, divine, rates));
            var order = Enumerable.Range(0, wanted + 1).Select(i => wanted - i)
                .Concat(Enumerable.Range(wanted + 1, profile.Tiers.Count - wanted - 1))
                .ToList();
            foreach (var mustShow in new[] { true, false })
            {
                foreach (var i in order)
                {
                    if (targets.TryGetValue(profile.Tiers[i].Tier, out var block) && (!mustShow || block.Action != "Hide"))
                        return (block, Retierer.LabelOf(profile, profile.Tiers[i].Tier));
                }
            }
        }
        return (hiddenBy, hiddenBy.Tier ?? "");
    }

    [GeneratedRegex(@"^BaseType\b")]
    private static partial Regex BaseTypeLine();

    [GeneratedRegex(@"^Continue\b")]
    private static partial Regex ContinueLine();
}
