using System.Text;
using System.Text.RegularExpressions;

namespace HWFilterAuto.Core.Filter;

/// <summary>
/// A loot filter kept as its lines, so that everything this program does not change
/// is written back byte for byte (line endings and BOM included).
/// </summary>
public sealed partial class FilterDocument
{
    public const string HeaderStart = "# [HWFilterAuto]";
    public const string HeaderEnd = "# [/HWFilterAuto]";
    public const string SafetyStart = "# [HWFilterAuto safety]";
    public const string SafetyEnd = "# [/HWFilterAuto safety]";

    private FilterDocument(List<string> lines, string newLine, bool hasBom)
    {
        Lines = lines;
        NewLine = newLine;
        HasBom = hasBom;
        Blocks = ParseBlocks(lines);
    }

    public List<string> Lines { get; private set; }

    public string NewLine { get; }

    public bool HasBom { get; }

    public IReadOnlyList<FilterBlock> Blocks { get; private set; }

    public static FilterDocument Load(string path) => Parse(File.ReadAllBytes(path));

    public static FilterDocument Parse(byte[] bytes)
    {
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        var offset = bom ? 3 : 0;
        return Parse(new UTF8Encoding(false).GetString(bytes, offset, bytes.Length - offset), bom);
    }

    public static FilterDocument Parse(string text, bool hasBom = false)
    {
        var newLine = text.Contains("\r\n", StringComparison.Ordinal) ? "\r\n" : "\n";
        var lines = text.Split('\n').Select(l => l.TrimEnd('\r')).ToList();
        return new FilterDocument(lines, newLine, hasBom);
    }

    public string ToText() => string.Join(NewLine, Lines);

    public byte[] ToBytes()
    {
        var body = new UTF8Encoding(false).GetBytes(ToText());
        if (!HasBom)
            return body;
        var result = new byte[body.Length + 3];
        result[0] = 0xEF;
        result[1] = 0xBB;
        result[2] = 0xBF;
        body.CopyTo(result, 3);
        return result;
    }

    /// <summary>Every name on any <c>BaseType ==</c> line of the filter, in any block.</summary>
    public HashSet<string> AllBaseTypeNames() =>
        Blocks.SelectMany(b => b.BaseTypes).ToHashSet(StringComparer.Ordinal);

    /// <summary>
    /// Gives each block in <paramref name="updates"/> a new BaseType list. A block that gets names
    /// is uncommented if it was commented out; a block left with no names is commented out, because
    /// a live block without its BaseType line would catch every item of its class.
    /// </summary>
    public void ApplyBaseTypes(IReadOnlyDictionary<FilterBlock, IReadOnlyCollection<string>> updates)
    {
        if (updates.Count == 0)
            return;

        var result = new List<string>(Lines.Count + updates.Count);
        var cursor = 0;
        foreach (var (block, names) in updates.OrderBy(u => u.Key.Start))
        {
            result.AddRange(Lines.GetRange(cursor, block.Start - cursor));
            result.AddRange(RewriteBlock(block, names));
            cursor = block.End;
        }
        result.AddRange(Lines.GetRange(cursor, Lines.Count - cursor));

        Lines = result;
        Blocks = ParseBlocks(Lines);
    }

    /// <summary>Puts this program's note at the top of the file, replacing the one an earlier run left.</summary>
    public void SetGeneratedHeader(IEnumerable<string> noteLines)
    {
        var startIndex = Lines.FindIndex(l => l.Trim() == HeaderStart);
        if (startIndex >= 0)
        {
            var endIndex = Lines.FindIndex(startIndex, l => l.Trim() == HeaderEnd);
            if (endIndex >= 0)
            {
                // Also drop the blank line written after the note.
                var count = endIndex - startIndex + 1;
                if (endIndex + 1 < Lines.Count && Lines[endIndex + 1].Length == 0)
                    count++;
                Lines.RemoveRange(startIndex, count);
            }
        }

        var header = new List<string> { HeaderStart };
        header.AddRange(noteLines.Select(l => "# " + l));
        header.Add(HeaderEnd);
        header.Add("");
        Lines.InsertRange(0, header);
        Blocks = ParseBlocks(Lines);
    }

    /// <summary>Removes the safety blocks an earlier run put in, so a generated file can be used as a template.</summary>
    public void RemoveSafetyRegion()
    {
        var startIndex = Lines.FindIndex(l => l.Trim().StartsWith(SafetyStart, StringComparison.Ordinal));
        if (startIndex < 0)
            return;
        var endIndex = Lines.FindIndex(startIndex, l => l.Trim() == SafetyEnd);
        if (endIndex < 0)
            return;
        var count = endIndex - startIndex + 1;
        if (endIndex + 1 < Lines.Count && Lines[endIndex + 1].Length == 0)
            count++;
        Lines.RemoveRange(startIndex, count);
        Blocks = ParseBlocks(Lines);
    }

    /// <summary>Puts lines at the very top of the file (the safety blocks, so that they win over every other block).</summary>
    public void InsertAtTop(IEnumerable<string> lines)
    {
        Lines.InsertRange(0, lines);
        Blocks = ParseBlocks(Lines);
    }

    private IEnumerable<string> RewriteBlock(FilterBlock block, IReadOnlyCollection<string> names)
    {
        var source = Lines.GetRange(block.Start, block.End - block.Start);

        if (names.Count == 0)
        {
            for (var i = 0; i < source.Count; i++)
            {
                if (block.Start + i == block.BaseTypeLine)
                    continue;
                yield return block.Commented ? source[i] : "#" + source[i];
            }
            yield break;
        }

        var body = source.Select((line, i) => i == 0
                ? (block.Commented ? UncommentHeader(line) : line)
                : (block.Commented ? Uncomment(line) : line))
            .ToList();

        var baseTypeIndex = block.BaseTypeLine - block.Start;
        if (baseTypeIndex > 0)
        {
            var indent = LeadingWhitespace().Match(body[baseTypeIndex]).Value;
            body[baseTypeIndex] = indent + FormatBaseType(names);
        }
        else
        {
            // Body lines share one indent (a tab in NeverSink filters, none in some FilterBlade exports).
            var indent = body.Count > 1 ? LeadingWhitespace().Match(body[1]).Value : "\t";
            var insertAt = 1;
            for (var i = 1; i < body.Count; i++)
            {
                if (ClassLine().IsMatch(body[i]))
                    insertAt = i + 1;
            }
            body.Insert(insertAt, indent + FormatBaseType(names));
        }

        foreach (var line in body)
            yield return line;
    }

    public static string FormatBaseType(IEnumerable<string> names) =>
        "BaseType == " + string.Join(" ", names.Distinct(StringComparer.Ordinal)
            .OrderBy(n => n, StringComparer.Ordinal)
            .Select(n => "\"" + n + "\""));

    private static string UncommentHeader(string line) => CommentedHeader().Replace(line, "${ws}${action} ", 1);

    public static string Uncomment(string line)
    {
        var hash = line.IndexOf('#');
        if (hash < 0 || line[..hash].Trim().Length != 0)
            return line;
        return line.Remove(hash, 1);
    }

    private static List<FilterBlock> ParseBlocks(List<string> lines)
    {
        var blocks = new List<FilterBlock>();
        var i = 0;
        while (i < lines.Count)
        {
            var header = Header().Match(lines[i]);
            if (!header.Success)
            {
                i++;
                continue;
            }

            var end = i + 1;
            while (end < lines.Count
                   && !string.IsNullOrWhiteSpace(lines[end])
                   && !Header().IsMatch(lines[end])
                   && !Separator().IsMatch(lines[end]))
            {
                end++;
            }

            var typeMatch = TypeTag().Match(lines[i]);
            var tierMatch = TierTag().Match(lines[i]);
            var block = new FilterBlock(
                i,
                end,
                header.Groups["c"].Success,
                header.Groups["action"].Value,
                typeMatch.Success ? typeMatch.Groups[1].Value : null,
                tierMatch.Success ? tierMatch.Groups[1].Value : null);

            for (var k = i + 1; k < end; k++)
            {
                var line = lines[k];
                if (block.BaseTypeLine < 0)
                {
                    var baseType = BaseTypeExact().Match(line);
                    if (baseType.Success)
                    {
                        block.BaseTypeLine = k;
                        foreach (Match name in Quoted().Matches(baseType.Groups["rest"].Value))
                            block.BaseTypes.Add(name.Groups[1].Value);
                    }
                }
                if (line.Contains("CustomAlertSound", StringComparison.Ordinal))
                    block.HasCustomSound = true;
            }

            blocks.Add(block);
            i = end;
        }
        return blocks;
    }

    [GeneratedRegex(@"^\s*(?<c>#\s*)?(?<action>Show|Hide|Minimal)(?=\s|$)")]
    private static partial Regex Header();

    [GeneratedRegex(@"^(?<ws>\s*)#\s*(?<action>Show|Hide|Minimal)(\s+|$)")]
    private static partial Regex CommentedHeader();

    [GeneratedRegex(@"^\s*#\s*[=\-]{3,}")]
    private static partial Regex Separator();

    [GeneratedRegex(@"\$type->(\S+)")]
    private static partial Regex TypeTag();

    [GeneratedRegex(@"\$tier->(\S+)")]
    private static partial Regex TierTag();

    [GeneratedRegex(@"^\s*#?\s*BaseType\s*==\s*(?<rest>.*)$")]
    private static partial Regex BaseTypeExact();

    [GeneratedRegex(@"^\s*Class\b")]
    private static partial Regex ClassLine();

    [GeneratedRegex(@"^\s*")]
    private static partial Regex LeadingWhitespace();

    [GeneratedRegex("\"([^\"]*)\"")]
    private static partial Regex Quoted();
}
