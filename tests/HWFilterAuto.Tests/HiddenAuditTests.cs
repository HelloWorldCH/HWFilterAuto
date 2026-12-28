using System.Text;
using HWFilterAuto.Core;
using HWFilterAuto.Core.Filter;
using HWFilterAuto.Core.Pricing;
using HWFilterAuto.Core.Tiering;

namespace HWFilterAuto.Tests;

/// <summary>Same cases as web/src/core/audit.test.ts.</summary>
public class HiddenAuditTests
{
    // Uniques with a boss-drop tier set to Hide outside the tier list, and a hide layer that catches the
    // Chaos Orb before its own currency tier does.
    private static readonly string Template = string.Join("\n",
        "Hide # $type->hidelayer $tier->currency",
        "\tClass == \"Stackable Currency\"",
        "\tBaseType == \"Chaos Orb\"",
        "\tSetFontSize 18",
        "",
        "Show # $type->uniques $tier->t1 !apex_stier",
        "\tRarity Unique",
        "\tBaseType == \"Gold Ring\"",
        "\tSetBackgroundColor 255 255 255 255",
        "\tPlayAlertSound 6 300",
        "",
        "Show # $type->uniques $tier->t2",
        "\tRarity Unique",
        "\tBaseType == \"Iron Ring\"",
        "\tSetBackgroundColor 188 96 37 255",
        "",
        "Hide # $type->uniques $tier->t3boss",
        "\tRarity Unique",
        "\tBaseType == \"Silk Robe\"",
        "\tSetFontSize 42",
        "",
        "Hide # $type->uniques $tier->hideable",
        "\tRarity Unique",
        "\tBaseType == \"Plate Belt\"",
        "\tSetFontSize 40",
        "",
        "Show # $type->currency $tier->b",
        "\tClass == \"Stackable Currency\"",
        "\tBaseType == \"Chaos Orb\"",
        "\tSetBackgroundColor 245 105 90 255",
        "",
        "Hide # $type->currency $tier->c",
        "\tClass == \"Stackable Currency\"",
        "\tBaseType == \"Exalted Orb\"",
        "");

    private static TierSettings Settings(Action<TierSettings>? patch = null)
    {
        var settings = new TierSettings
        {
            Profiles =
            {
                ["general"] = new TierProfile
                {
                    Tiers =
                    [
                        new() { Tier = "b", Label = "B", Min = 1, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "c", Label = "C" },
                    ],
                },
                ["uniques"] = new TierProfile
                {
                    Tiers =
                    [
                        new() { Tier = "t1", Label = "T1", Min = 1, Unit = CurrencyUnit.Divine },
                        new() { Tier = "t2", Label = "T2", Min = 5, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "hideable", Label = "T4" },
                    ],
                },
            },
            Types =
            {
                ["currency"] = new TypeRule { Profile = "general", Label = "Currency" },
                ["uniques"] = new TypeRule { Profile = "uniques", Source = PriceSource.UniqueBases, Label = "Uniques" },
            },
        };
        patch?.Invoke(settings);
        return settings;
    }

    private static readonly PriceBook Book = new()
    {
        League = "Test",
        Rates = new Rates(ChaosPerDivine: 25, ExaltedPerDivine: 300),
        FetchedAt = new DateTimeOffset(2026, 12, 22, 0, 0, 0, TimeSpan.Zero),
        Exchange = [new ExchangePrice("Chaos Orb", "Currency", 0.04, 100)],
        Listings =
        [
            new ListingPrice("Temporalis", "Silk Robe", "UniqueArmours", 2000, 28, false),
            new ListingPrice("Andvarius", "Gold Ring", "UniqueAccessories", 3, 50, false),
        ],
    };

    private static BuiltFilter Run(TierSettings settings, string? template = null) =>
        FilterGenerator.Build(Encoding.UTF8.GetBytes(template ?? Template), "test.filter", Book, settings,
            new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero));

    private static string Text(byte[] bytes) => Encoding.UTF8.GetString(bytes);

    [Fact]
    public void Valuable_unique_hidden_outside_the_tier_list_is_shown_with_the_T1_look()
    {
        var result = Run(Settings());
        var silk = Assert.Single(result.Hidden);
        Assert.Equal(("Silk Robe", HiddenReason.OwnBlock, "T1", true), (silk.Name, silk.Reason, silk.RescueTier, silk.Rescued));
        Assert.Equal("Hide # $type->uniques $tier->t3boss", silk.HiddenByHeader);

        var output = Text(result.Bytes);
        Assert.Contains("Show # HWFilterAuto safety: Uniques T1\n\tRarity Unique\n\tBaseType == \"Silk Robe\"\n\tSetBackgroundColor 255 255 255 255\n\tPlayAlertSound 6 300\n", output);
        Assert.Contains("# Safety   : 1 items worth >= 5 c that this filter hid are shown by the safety blocks below", output);
        Assert.Equal("Hide # $type->uniques $tier->t3boss", output.Split('\n')[silk.HiddenByLine - 1]);
    }

    [Fact]
    public void Block_from_elsewhere_that_hides_an_item_first_is_named()
    {
        var result = Run(Settings(s => s.HiddenWarnMin = 1));
        var chaos = result.Hidden.Single(h => h.Name == "Chaos Orb");
        Assert.Equal((HiddenReason.OtherBlock, "B", true), (chaos.Reason, chaos.RescueTier, chaos.Rescued));
        Assert.Contains("Show # HWFilterAuto safety: Currency B\n\tClass == \"Stackable Currency\"\n\tBaseType == \"Chaos Orb\"\n\tSetBackgroundColor 245 105 90 255\n", Text(result.Bytes));
        Assert.True(result.Retier.Changes.Single(c => c.Name == "Chaos Orb").NewShown);
    }

    [Fact]
    public void Safety_net_off_only_warns()
    {
        var result = Run(Settings(s => s.RescueHidden = false));
        Assert.Equal([("Silk Robe", false)], result.Hidden.Select(h => (h.Name, h.Rescued)));
        var output = Text(result.Bytes);
        Assert.DoesNotContain(FilterDocument.SafetyStart, output);
        Assert.Contains("# Warning  : 1 items worth >= 5 c are hidden by this filter (safety net off)", output);
    }

    [Fact]
    public void Safety_blocks_are_replaced_when_a_generated_file_is_the_template()
    {
        var first = Text(Run(Settings()).Bytes);
        var second = Text(Run(Settings(), first).Bytes);
        Assert.Single(second.Split(FilterDocument.SafetyStart).Skip(1));
        Assert.Equal(first, second);
    }

    [Fact]
    public void Later_block_overrides_a_Continue_block()
    {
        var doc = FilterDocument.Parse(string.Join("\n", "Hide", "\tBaseType == \"Divine Orb\"", "\tContinue", "", "Show", "\tBaseType == \"Divine Orb\"", ""));
        Assert.True(new FilterSimulator(doc).Decide(new SimItem("Divine Orb", [], Rarity.Normal)).Shown);
    }

    [Fact]
    public void Classes_come_from_the_item_section_not_from_mixed_blocks()
    {
        var doc = FilterDocument.Parse(string.Join("\n",
            "Show # $type->exotic $tier->x",
            "\tClass == \"Body Armours\" \"Boots\"",
            "\tBaseType == \"Ritual Tablet\" \"Silk Robe\"",
            "",
            "Show # $type->fragments->generic $tier->a",
            "\tBaseType == \"Ritual Tablet\"",
            ""));
        var classes = FilterSimulator.BuildClassIndex(doc, new HashSet<string> { "fragments->generic" });
        Assert.Empty(classes("Ritual Tablet"));
        Assert.Equal(["Body Armours", "Boots"], classes("Silk Robe"));
    }

    [Fact]
    public void Item_the_template_does_not_name_is_warned_about_but_not_added()
    {
        // A catch-all at the end hides every other currency; the template has no Orb of Annulment.
        var template = Template + string.Join("\n", "Hide # $type->hideall", "\tClass == \"Stackable Currency\"", "\tSetFontSize 18", "");
        var book = new PriceBook
        {
            League = Book.League,
            Rates = Book.Rates,
            FetchedAt = Book.FetchedAt,
            Exchange = [.. Book.Exchange, new ExchangePrice("Orb of Annulment", "Currency", 0.5, 50)],
            Listings = Book.Listings,
        };
        var result = FilterGenerator.Build(Encoding.UTF8.GetBytes(template), "test.filter", book, Settings(),
            new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero));

        var annul = result.Hidden.Single(h => h.Name == "Orb of Annulment");
        Assert.Equal((HiddenReason.NotInFilter, false, "Currency"), (annul.Reason, annul.Rescued, annul.TypeLabel));
        Assert.Equal("Hide # $type->hideall", annul.HiddenByHeader);
        var output = Text(result.Bytes);
        Assert.DoesNotContain("Orb of Annulment", output);
        Assert.Contains("# Warning  : 1 items worth >= 5 c are not in the template and are hidden (update the template)", output);
        Assert.Contains("# Safety   : 1 items worth >= 5 c", output);
    }

    [Fact]
    public void Price_with_too_few_trades_keeps_the_template_tier()
    {
        // Exalted Orb at 2.5 c would go from C to B, but only one was traded.
        var book = new PriceBook
        {
            League = Book.League,
            Rates = Book.Rates,
            FetchedAt = Book.FetchedAt,
            Exchange = [.. Book.Exchange, new ExchangePrice("Exalted Orb", "Currency", 0.1, 0.1)],
            Listings = Book.Listings,
        };
        BuiltFilter Build(double minTraded) => FilterGenerator.Build(Encoding.UTF8.GetBytes(Template), "test.filter", book,
            Settings(s => s.MinTraded = minTraded), new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero));

        var thin = Build(3).Retier.Changes.Single(c => c.Name == "Exalted Orb");
        Assert.Equal((TierChangeKind.ThinVolume, "C", "C", 1.0), (thin.Kind, thin.OldTier, thin.NewTier, thin.Price!.Traded));
        Assert.Equal((TierChangeKind.Moved, "B"), Build(0).Retier.Changes.Single(c => c.Name == "Exalted Orb") is var moved ? (moved.Kind, moved.NewTier) : default);
    }

    [Fact]
    public void Conditions_it_cannot_judge_count_as_not_met()
    {
        var doc = FilterDocument.Parse(string.Join("\n", "Hide", "\tWidth >= 2", "\tBaseType == \"Silk Robe\"", ""));
        Assert.True(new FilterSimulator(doc).Decide(new SimItem("Silk Robe", [], Rarity.Unique)).Shown);
    }
}
