using System.Globalization;

namespace HWFilterAuto.Core.Pricing;

/// <summary>The currencies a price or a threshold can be written in.</summary>
public enum CurrencyUnit
{
    Divine,
    Chaos,
    Exalted,
}

/// <summary>Exchange rates of one league, as poe.ninja reports them, used to convert to and from Divine Orbs.</summary>
public sealed record Rates(double ChaosPerDivine, double ExaltedPerDivine)
{
    public double ToDivine(double value, CurrencyUnit unit) => unit switch
    {
        CurrencyUnit.Divine => value,
        CurrencyUnit.Chaos => value / ChaosPerDivine,
        CurrencyUnit.Exalted => value / ExaltedPerDivine,
        _ => throw new ArgumentOutOfRangeException(nameof(unit)),
    };

    public double FromDivine(double divine, CurrencyUnit unit) => unit switch
    {
        CurrencyUnit.Divine => divine,
        CurrencyUnit.Chaos => divine * ChaosPerDivine,
        CurrencyUnit.Exalted => divine * ExaltedPerDivine,
        _ => throw new ArgumentOutOfRangeException(nameof(unit)),
    };

    /// <summary>Formats a Divine value in the unit a player would say it in: div, then c, then ex.</summary>
    public string Format(double divine)
    {
        var ci = CultureInfo.InvariantCulture;
        if (divine >= 1)
            return divine.ToString(divine >= 100 ? "0" : "0.##", ci) + " div";
        var chaos = divine * ChaosPerDivine;
        if (chaos >= 1)
            return chaos.ToString("0.#", ci) + " c";
        var ex = divine * ExaltedPerDivine;
        return ex.ToString(ex >= 10 ? "0" : "0.#", ci) + " ex";
    }

    public static string ShortName(CurrencyUnit unit) => unit switch
    {
        CurrencyUnit.Divine => "div",
        CurrencyUnit.Chaos => "c",
        CurrencyUnit.Exalted => "ex",
        _ => unit.ToString(),
    };
}
