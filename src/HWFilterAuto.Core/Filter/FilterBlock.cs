namespace HWFilterAuto.Core.Filter;

/// <summary>
/// One Show/Hide block of a filter, commented out or not, with the NeverSink tags
/// (<c>$type-&gt;...</c> and <c>$tier-&gt;...</c>) read from its first line.
/// </summary>
public sealed class FilterBlock
{
    internal FilterBlock(int start, int end, bool commented, string action, string? type, string? tier)
    {
        Start = start;
        End = end;
        Commented = commented;
        Action = action;
        Type = type;
        Tier = tier;
    }

    /// <summary>Index of the Show/Hide line.</summary>
    public int Start { get; }

    /// <summary>Index one past the block's last line.</summary>
    public int End { get; }

    /// <summary>True when the whole block is commented out (<c>#Show ...</c>): NeverSink leaves an empty tier like this.</summary>
    public bool Commented { get; }

    /// <summary>Show, Hide or Minimal.</summary>
    public string Action { get; }

    public string? Type { get; }

    public string? Tier { get; }

    /// <summary>Index of the <c>BaseType == ...</c> line, or -1.</summary>
    public int BaseTypeLine { get; internal set; } = -1;

    /// <summary>The names on the <c>BaseType ==</c> line, in file order.</summary>
    public List<string> BaseTypes { get; } = [];

    /// <summary>True when the block plays its own sound file (CustomAlertSound): a style the player set by hand.</summary>
    public bool HasCustomSound { get; internal set; }

    /// <summary>Shown when the block is live and its action is Show or Minimal.</summary>
    public bool IsShown => !Commented && Action != "Hide";

    public override string ToString() => $"{(Commented ? "#" : "")}{Action} {Type}/{Tier} @{Start + 1} ({BaseTypes.Count})";
}
