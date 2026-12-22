using System.Globalization;
using System.Text.RegularExpressions;

namespace HWFilterAuto.Core.Filter;

public enum Rarity
{
    Normal,
    Magic,
    Rare,
    Unique,
}

/// <param name="Name">Base type (the item name for currency, the base for a unique).</param>
/// <param name="Classes">Item classes this item may have, read from the filter's own blocks; empty if unknown.</param>
public sealed record SimItem(string Name, IReadOnlyList<string> Classes, Rarity Rarity);

/// <param name="Block">The block that decides visibility, or null when no block matches (the game then shows it).</param>
public sealed record Decision(FilterBlock? Block, bool Shown);

/// <summary>
/// Decides, like the game does, which block of a filter shows or hides an item: blocks are read top
/// to bottom, the first matching block wins, and a block with Continue lets later blocks override it.
/// The item is a plain endgame drop (area level 80, stack of 1, not corrupted, no quality or sockets).
/// A condition this cannot judge (Width, DropLevel, HasExplicitMod...) counts as not met, so blocks
/// that need it are skipped. Port of web/src/core/simulate.ts: keep the two in step.
/// </summary>
public sealed partial class FilterSimulator
{
    public const int AreaLevel = 80;

    private static readonly HashSet<string> Actions =
    [
        "SetFontSize", "SetTextColor", "SetBorderColor", "SetBackgroundColor", "PlayAlertSound",
        "PlayAlertSoundPositional", "CustomAlertSound", "CustomAlertSoundOptional", "DisableDropSound",
        "EnableDropSound", "DisableDropSoundIfAlertSound", "EnableDropSoundIfAlertSound", "MinimapIcon",
        "PlayEffect", "Continue",
    ];

    /// <summary>Number properties of a plain endgame drop. Others (Width, DropLevel, BaseArmour...) are unknown.</summary>
    private static readonly Dictionary<string, double> Numbers = new()
    {
        ["AreaLevel"] = AreaLevel,
        ["ItemLevel"] = AreaLevel,
        ["StackSize"] = 1,
        ["Quality"] = 0,
        ["Sockets"] = 0,
        ["GemLevel"] = 0,
        ["WaystoneTier"] = 0,
    };

    private readonly List<CompiledBlock> _compiled;

    public FilterSimulator(FilterDocument doc)
    {
        _compiled = doc.Blocks
            .Where(b => !b.Commented)
            .Select(b => Compile(b, doc.Lines.GetRange(b.Start + 1, b.End - b.Start - 1)))
            .ToList();
    }

    public Decision Decide(SimItem item)
    {
        CompiledBlock? last = null;
        foreach (var block in _compiled)
        {
            if (!block.Tests.All(test => test(item)))
                continue;
            last = block;
            if (!block.Continues)
                break;
        }
        return new Decision(last?.Block, last is null || !last.Hide);
    }

    public static bool IsActionLine(string line)
    {
        var match = Keyword().Match(line);
        return match.Success && Actions.Contains(match.Groups[1].Value);
    }

    /// <summary>Drops a trailing # comment that is not inside quotes.</summary>
    public static string StripComment(string line)
    {
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            if (line[i] == '"')
                quoted = !quoted;
            else if (line[i] == '#' && !quoted)
                return line[..i];
        }
        return line;
    }

    /// <summary>
    /// The item classes the filter gives each name. The blocks of the item's own section (a tiered
    /// $type) are trusted first: a name also sits in mixed blocks (e.g. exceptional bases, whose Class
    /// list covers every gear class) that say nothing about its class. Without a section block, the
    /// classes every block naming it agrees on are used. Empty means unknown: Class conditions then fail.
    /// </summary>
    public static Func<string, IReadOnlyList<string>> BuildClassIndex(FilterDocument doc, ISet<string> sectionTypes)
    {
        var classesOf = new Dictionary<FilterBlock, List<string>?>();
        foreach (var block in doc.Blocks)
        {
            List<string>? classes = null;
            for (var k = block.Start + 1; k < block.End; k++)
            {
                var line = StripComment(LeadingHash().Replace(doc.Lines[k], "", 1));
                var match = ClassLine().Match(line);
                if (match.Success)
                    (classes ??= []).AddRange(Values(match.Groups[2].Value));
            }
            classesOf[block] = classes;
        }

        var byName = new Dictionary<string, List<FilterBlock>>(StringComparer.Ordinal);
        foreach (var block in doc.Blocks)
        {
            foreach (var name in block.BaseTypes)
            {
                if (!byName.TryGetValue(name, out var list))
                    byName[name] = list = [];
                list.Add(block);
            }
        }

        var cache = new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
        return name =>
        {
            if (cache.TryGetValue(name, out var cached))
                return cached;
            var blocks = byName.GetValueOrDefault(name) ?? [];
            var section = blocks.Where(b => b.Type is not null && sectionTypes.Contains(b.Type)).ToList();
            List<string> result;
            if (section.Count > 0)
            {
                result = section.SelectMany(b => classesOf[b] ?? []).Distinct(StringComparer.Ordinal).ToList();
            }
            else
            {
                var lists = blocks.Select(b => classesOf[b]).Where(c => c is not null).Select(c => c!).ToList();
                result = lists.Count == 0
                    ? []
                    : lists.Skip(1).Aggregate((IEnumerable<string>)lists[0], (acc, list) => acc.Where(list.Contains))
                        .Distinct(StringComparer.Ordinal).ToList();
            }
            cache[name] = result;
            return result;
        };
    }

    private static CompiledBlock Compile(FilterBlock block, List<string> body)
    {
        var tests = new List<Func<SimItem, bool>>();
        var continues = false;
        foreach (var raw in body)
        {
            var line = StripComment(raw);
            if (string.IsNullOrWhiteSpace(line))
                continue;
            var match = Condition().Match(line);
            if (!match.Success)
            {
                tests.Add(_ => false);
                continue;
            }
            var keyword = match.Groups[1].Value;
            if (keyword == "Continue")
                continues = true;
            if (Actions.Contains(keyword))
                continue;
            var op = match.Groups[2].Success ? match.Groups[2].Value : null;
            tests.Add(CompileCondition(keyword, op, Values(match.Groups[3].Value)));
        }
        return new CompiledBlock(block, block.Action == "Hide", continues, tests);
    }

    private static Func<SimItem, bool> CompileCondition(string keyword, string? op, List<string> values)
    {
        if (keyword == "BaseType")
        {
            var list = StringTest(op, values);
            return item => list([item.Name]);
        }
        if (keyword == "Class")
        {
            var list = StringTest(op, values);
            return item => item.Classes.Count > 0 && list(item.Classes);
        }
        if (keyword == "Rarity")
            return RarityTest(op, values);
        if (Numbers.TryGetValue(keyword, out var value))
        {
            var test = NumberTest(op, values);
            return _ => test(value);
        }
        if (values.Count == 1 && values[0] is "True" or "False")
        {
            // Corrupted, Mirrored, Identified, AnyEnchantment, AlwaysShow...: all false on a plain drop.
            var wanted = values[0] == "True";
            var negate = op is "!=" or "!";
            return _ => (wanted == false) != negate;
        }
        return _ => false;
    }

    /// <summary>BaseType / Class lists: no operator or = is "contains", == is "equals", ! and != negate them.</summary>
    private static Func<IReadOnlyList<string>, bool> StringTest(string? op, List<string> values)
    {
        if (op is "==" or "!=")
        {
            var set = values.ToHashSet(StringComparer.Ordinal);
            var negate = op == "!=";
            return candidates => candidates.Any(set.Contains) != negate;
        }
        var notContains = op == "!";
        return candidates => candidates.Any(c => values.Any(v => c.Contains(v, StringComparison.Ordinal))) != notContains;
    }

    private static Func<SimItem, bool> RarityTest(string? op, List<string> values)
    {
        var ranks = values.Select(v => Enum.TryParse<Rarity>(v, out var r) && Enum.IsDefined(r) && v == r.ToString() ? (int)r : -1)
            .Where(r => r >= 0)
            .Select(r => r.ToString(CultureInfo.InvariantCulture))
            .ToList();
        var compare = NumberTest(op, ranks);
        return item => compare((int)item.Rarity);
    }

    private static Func<double, bool> NumberTest(string? op, List<string> values)
    {
        var numbers = values
            .Select(v => double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) ? (double?)n : null)
            .Where(n => n is not null && double.IsFinite(n.Value))
            .Select(n => n!.Value)
            .ToList();
        if (numbers.Count == 0)
            return _ => false;
        var first = numbers[0];
        return op switch
        {
            "<" => a => a < first,
            "<=" => a => a <= first,
            ">" => a => a > first,
            ">=" => a => a >= first,
            "!=" or "!" => a => !numbers.Contains(a),
            _ => a => numbers.Contains(a),
        };
    }

    private static List<string> Values(string rest) =>
        Value().Matches(rest).Select(m => m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value).ToList();

    private sealed record CompiledBlock(FilterBlock Block, bool Hide, bool Continues, List<Func<SimItem, bool>> Tests);

    [GeneratedRegex(@"^\s*([A-Za-z]+)\s*(==|!=|<=|>=|=|<|>|!)?\s*(.*)$")]
    private static partial Regex Condition();

    [GeneratedRegex("\"([^\"]*)\"|(\\S+)")]
    private static partial Regex Value();

    [GeneratedRegex(@"^\s*([A-Za-z]+)")]
    private static partial Regex Keyword();

    [GeneratedRegex(@"^\s*Class\s*(==|=)?\s*(.*)$")]
    private static partial Regex ClassLine();

    [GeneratedRegex(@"^\s*#")]
    private static partial Regex LeadingHash();
}
