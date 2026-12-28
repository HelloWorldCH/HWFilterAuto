using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using HWFilterAuto.Core;
using HWFilterAuto.Core.Pricing;
using HWFilterAuto.Core.Tiering;

namespace HWFilterAuto;

/// <summary>
/// Runs without a window when the exe gets arguments, e.g. from a scheduled task:
/// <c>HWFilterAuto.exe --template "playkite1.0.filter" --league "Conquerors of Wraeclast"</c>.
/// Thresholds come from the settings saved by the window.
/// </summary>
internal static class Cli
{
    private const string Usage = """
        HWFilterAuto - re-tier a Path of Exile 2 loot filter by poe.ninja prices

        Usage:
          HWFilterAuto.exe                       open the window
          HWFilterAuto.exe --template <file> [--league <name>] [--output <file>]
                           [--min-listings <n>] [--min-traded <n>] [--unpriced-lowest] [--no-safety]
                           [--report <file.csv>]
          HWFilterAuto.exe --list-leagues

          --template   filter to start from (its colours and sounds are kept)
          --league     poe.ninja league name (default: the one saved in the window,
                       else the first current league)
          --output     file to write (default: <template>_auto.filter next to the template)
          --report     also write every item's price and tier to a CSV file
          --min-traded an exchange price (currency, runes, omens...) needs about this many
                       items traded, else the item keeps its template tier (default 3)
          --no-safety  only warn about valuable items the template hides; do not add
                       the Show blocks that keep them visible
        Price thresholds are the ones saved in the window (%APPDATA%\HWFilterAuto\settings.json).
        Log files: %APPDATA%\HWFilterAuto\logs (or logs\ next to a portable settings file).
        """;

    [DllImport("kernel32.dll")]
    private static extern bool AttachConsole(int processId);

    public static async Task<int> RunAsync(string[] args)
    {
        AttachConsole(-1);
        var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        Console.SetOut(stdout);
        Console.SetError(stdout);
        Console.WriteLine();

        try
        {
            return await RunCoreAsync(args);
        }
        catch (Exception ex)
        {
            Console.WriteLine("Error: " + ex.Message);
            Console.WriteLine("Log    : " + AppLog.CurrentFile);
            AppLog.Error("command line", ex);
            return 1;
        }
    }

    private static async Task<int> RunCoreAsync(string[] args)
    {
        string? template = null, league = null, output = null, report = null;
        var settings = AppSettings.Load();
        var tiers = settings.Tiers;

        for (var i = 0; i < args.Length; i++)
        {
            string Next() => i + 1 < args.Length ? args[++i] : throw new ArgumentException($"{args[i]} needs a value");
            switch (args[i].ToLowerInvariant())
            {
                case "--template": template = Next(); break;
                case "--league": league = Next(); break;
                case "--output": output = Next(); break;
                case "--report": report = Next(); break;
                case "--min-listings": tiers.MinListings = int.Parse(Next(), CultureInfo.InvariantCulture); break;
                case "--min-traded": tiers.MinTraded = double.Parse(Next(), CultureInfo.InvariantCulture); break;
                case "--unpriced-lowest": tiers.UnpricedToLowest = true; break;
                case "--no-safety": tiers.RescueHidden = false; break;
                case "--list-leagues":
                    using (var client = new PoeNinjaClient())
                    {
                        foreach (var l in await client.GetLeaguesAsync())
                            Console.WriteLine($"{l.Name}{(l.Old ? "  (old)" : "")}");
                    }
                    return 0;
                case "-h" or "--help" or "/?":
                    Console.WriteLine(Usage);
                    return 0;
                default:
                    Console.WriteLine($"Unknown option: {args[i]}\n");
                    Console.WriteLine(Usage);
                    return 2;
            }
        }

        if (template is null)
        {
            Console.WriteLine(Usage);
            return 2;
        }
        if (!File.Exists(template))
        {
            var inFolder = Path.Combine(settings.FilterFolder ?? AppSettings.DefaultFilterFolder, template);
            template = File.Exists(inFolder) ? inFolder : throw new FileNotFoundException("Template not found", template);
        }
        output ??= Path.Combine(Path.GetDirectoryName(Path.GetFullPath(template))!, AppSettings.DefaultOutputName(template));

        using var ninja = new PoeNinjaClient();
        if (league is null)
        {
            var leagues = await ninja.GetLeaguesAsync();
            league = settings.League is { } saved && leagues.Any(l => l.Name == saved)
                ? saved
                : leagues.First(l => !l.Old && !l.Hardcore).Name;
        }

        Console.WriteLine($"League   : {league}");
        var book = await ninja.GetPriceBookAsync(league);
        foreach (var warning in book.Warnings)
            Console.WriteLine($"Warning  : {warning}");

        AppLog.Write($"league {league}: {book.Exchange.Count} exchange, {book.Listings.Count} listings, warnings: {string.Join("; ", book.Warnings)}");
        var result = FilterGenerator.Generate(template, output, book, tiers);
        AppLog.Write($"wrote {result.OutputPath} from {template}: moved {result.Retier.Moved}, hidden {result.Hidden.Count} ({result.Hidden.Count(h => h.Rescued)} rescued)");
        var rates = book.Rates;
        Console.WriteLine($"Rates    : 1 div = {rates.ExaltedPerDivine:0.#} ex = {rates.ChaosPerDivine:0.#} c");
        Console.WriteLine($"Template : {template}");
        Console.WriteLine($"Output   : {result.OutputPath}");
        if (result.BackupPath is not null)
            Console.WriteLine($"Backup   : {result.BackupPath}");
        Console.WriteLine($"Moved    : {result.Retier.Moved} items");
        Console.WriteLine();

        foreach (var change in result.Retier.Changes.Where(c => c.Kind == TierChangeKind.Moved)
                     .OrderBy(c => c.TypeLabel).ThenByDescending(c => c.Price?.Divine ?? 0))
        {
            var price = change.Price is null ? "no price" : rates.Format(change.Price.Divine);
            Console.WriteLine($"  {change.TypeLabel,-26} {change.Name,-42} {price,10}  {change.OldTier,4} -> {change.NewTier,-4} {(change.NewShown ? "" : "(hidden)")}");
        }

        var thin = result.Retier.Changes.Where(c => c.Kind == TierChangeKind.ThinVolume).ToList();
        if (thin.Count > 0)
        {
            Console.WriteLine();
            Console.WriteLine($"Thin     : {thin.Count} items traded fewer than {tiers.MinTraded:0.##} times keep their template tier");
            foreach (var c in thin.OrderByDescending(c => c.Price!.Divine).Take(10))
                Console.WriteLine($"  {c.TypeLabel,-26} {c.Name,-42} {rates.Format(c.Price!.Divine),10}  ~{c.Price.Traded:0.#} traded, stays {c.OldTier}");
        }

        Console.WriteLine();
        var warn = HiddenAudit.WarnLabel(tiers);
        if (result.Hidden.Count == 0)
        {
            Console.WriteLine($"Hidden   : no item worth >= {warn} is hidden by this filter");
        }
        else
        {
            Console.WriteLine($"Hidden   : {result.Hidden.Count} items worth >= {warn} would be hidden by the template" +
                              (tiers.RescueHidden ? " (shown by the safety blocks at the top)" : " (safety net off: still hidden)"));
            foreach (var h in result.Hidden)
            {
                var label = h.Price.Source == h.Name ? h.Name : $"{h.Name} [{h.Price.Source}]";
                var outcome = h.Rescued ? "shown as " + h.RescueTier
                    : h.Reason == HiddenReason.NotInFilter ? "HIDDEN (not in the template: update it)"
                    : "HIDDEN";
                Console.WriteLine($"  {label,-44} {rates.Format(h.Price.Divine),10}  line {h.HiddenByLine,5}: {h.HiddenByHeader}  -> {outcome}");
            }
        }

        if (report is not null)
        {
            WriteReport(report, result);
            Console.WriteLine();
            Console.WriteLine($"Report   : {Path.GetFullPath(report)}");
        }
        return 0;
    }

    internal static void WriteReport(string path, GenerateResult result)
    {
        var ci = CultureInfo.InvariantCulture;
        var sb = new StringBuilder("type,item,price_divine,price,from,to,shown,status,price_source\n");
        foreach (var c in result.Retier.Changes)
        {
            sb.Append(Csv(c.TypeLabel)).Append(',').Append(Csv(c.Name)).Append(',')
              .Append(c.Price?.Divine.ToString("0.#####", ci) ?? "").Append(',')
              .Append(c.Price is null ? "" : Csv(result.Prices.Rates.Format(c.Price.Divine))).Append(',')
              .Append(Csv(c.OldTier)).Append(',').Append(Csv(c.NewTier)).Append(',')
              .Append(c.NewShown ? "show" : "hide").Append(',').Append(c.Kind).Append(',')
              .Append(Csv(c.Price?.Source ?? "")).Append('\n');
        }
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(true));
    }

    private static string Csv(string value) =>
        value.IndexOfAny([',', '"', '\n']) >= 0 ? "\"" + value.Replace("\"", "\"\"") + "\"" : value;
}
