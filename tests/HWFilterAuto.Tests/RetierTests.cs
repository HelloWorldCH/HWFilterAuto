using HWFilterAuto.Core.Filter;
using HWFilterAuto.Core.Pricing;
using HWFilterAuto.Core.Tiering;

namespace HWFilterAuto.Tests;

public class RetierTests
{
    // A cut-down NeverSink layout: a hand-styled tier (ss), a main tier list with a second
    // hand-styled block in the same tier (Divine), an empty tier left commented out, and a
    // section nobody tiers.
    private const string Template =
        "# header\r\n" +
        "\r\n" +
        "Show # $type->currency $tier->ss !apex_stier\r\n" +
        "\tClass == \"Stackable Currency\"\r\n" +
        "\tBaseType == \"Mirror of Kalandra\"\r\n" +
        "\tCustomAlertSound \"sounds/mirror.mp3\" 100\r\n" +
        "\r\n" +
        "Show # $type->currency $tier->s !apex_stier\r\n" +
        "\tClass == \"Stackable Currency\"\r\n" +
        "\tBaseType == \"Fracturing Orb\" \"Thaumaturgic Flux (Level 20)\"\r\n" +
        "\tSetBackgroundColor 255 255 255 255\r\n" +
        "\tCustomAlertSound \"sounds/ou.mp3\" 100\r\n" +
        "\r\n" +
        "Show # $type->currency $tier->s !apex_stier\r\n" +
        "\tClass == \"Stackable Currency\"\r\n" +
        "\tBaseType == \"Divine Orb\"\r\n" +
        "\tCustomAlertSound \"sounds/dv.mp3\" 100\r\n" +
        "\r\n" +
        "Show # %H8 $type->currency $tier->a !currency_a\r\n" +
        "\tClass == \"Stackable Currency\"\r\n" +
        "\tBaseType == \"Orb of Annulment\"\r\n" +
        "\tSetBackgroundColor 245 105 90 255\r\n" +
        "\r\n" +
        "#Show  # %H7 $type->currency $tier->b !currency_b\r\n" +
        "#\tClass == \"Stackable Currency\"\r\n" +
        "#\tSetBackgroundColor 245 105 90 255\r\n" +
        "\r\n" +
        "Hide # %H6 $type->currency $tier->c !currency_c\r\n" +
        "\tClass == \"Stackable Currency\"\r\n" +
        "\tBaseType == \"Chaos Orb\" \"Mystery Orb\"\r\n" +
        "\tSetFontSize 40\r\n" +
        "\r\n" +
        "Show # $type->gems->special $tier->c\r\n" +
        "\tBaseType == \"Fracturing Orb\"\r\n";

    private static readonly Rates Rates = new(ChaosPerDivine: 25, ExaltedPerDivine: 300);

    private static TierSettings Settings()
    {
        var settings = new TierSettings
        {
            Profiles =
            {
                ["general"] = new TierProfile
                {
                    Tiers =
                    [
                        new() { Tier = "s", Label = "S", Min = 1, Unit = CurrencyUnit.Divine },
                        new() { Tier = "a", Label = "A", Min = 5, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "b", Label = "B", Min = 1, Unit = CurrencyUnit.Chaos },
                        new() { Tier = "c", Label = "C" },
                    ],
                },
            },
            Types = { ["currency"] = new TypeRule { Profile = "general", Label = "Currency" } },
        };
        return settings;
    }

    private static ResolvedPrices Prices(params (string Name, double Divine)[] items) =>
        new(Rates,
            items.ToDictionary(i => i.Name, i => new PricedItem(i.Name, i.Divine, "Currency", i.Name)),
            new Dictionary<string, PricedItem>());

    private static FilterBlock Block(FilterDocument doc, string type, string tier, int index = 0) =>
        doc.Blocks.Where(b => b.Type == type && b.Tier == tier).ElementAt(index);

    [Fact]
    public void Cheap_item_leaves_the_divine_tier_and_an_empty_tier_comes_alive()
    {
        var doc = FilterDocument.Parse(Template);
        // Thaumaturgic Flux (Level 20) is worth about 1 chaos: it must leave tier S for tier B,
        // which the template left commented out because it was empty.
        var result = Retierer.Apply(doc, Prices(("Thaumaturgic Flux (Level 20)", 0.044), ("Fracturing Orb", 1.5)), Settings());

        Assert.Equal(["Fracturing Orb"], Block(doc, "currency", "s").BaseTypes);
        var b = Block(doc, "currency", "b");
        Assert.False(b.Commented);
        Assert.Equal(["Thaumaturgic Flux (Level 20)"], b.BaseTypes);
        Assert.Contains("Show # %H7 $type->currency $tier->b !currency_b\r\n\tClass == \"Stackable Currency\"\r\n\tBaseType == \"Thaumaturgic Flux (Level 20)\"\r\n\tSetBackgroundColor 245 105 90 255\r\n", doc.ToText());

        var change = Assert.Single(result.Changes, c => c.Name == "Thaumaturgic Flux (Level 20)");
        Assert.Equal(("S", "B", TierChangeKind.Moved), (change.OldTier, change.NewTier, change.Kind));
    }

    [Fact]
    public void Emptied_tier_is_commented_out_without_its_basetype_line()
    {
        var doc = FilterDocument.Parse(Template);
        Retierer.Apply(doc, Prices(("Orb of Annulment", 2)), Settings());

        var a = Block(doc, "currency", "a");
        Assert.True(a.Commented);
        Assert.Contains("#Show # %H8 $type->currency $tier->a !currency_a\r\n#\tClass == \"Stackable Currency\"\r\n#\tSetBackgroundColor 245 105 90 255\r\n", doc.ToText());
        Assert.Contains("Orb of Annulment", Block(doc, "currency", "s").BaseTypes);
    }

    [Fact]
    public void Hand_styled_blocks_and_unpriced_items_stay_put()
    {
        var doc = FilterDocument.Parse(Template);
        // Divine and Mirror have their own sound blocks; Mystery Orb has no price.
        var result = Retierer.Apply(doc, Prices(("Divine Orb", 1), ("Mirror of Kalandra", 0.01)), Settings());

        Assert.Equal(["Mirror of Kalandra"], Block(doc, "currency", "ss").BaseTypes);
        Assert.Equal(["Divine Orb"], Block(doc, "currency", "s", 1).BaseTypes);
        Assert.Contains("Mystery Orb", Block(doc, "currency", "c").BaseTypes);
        Assert.Equal(TierChangeKind.NoPrice, result.Changes.Single(c => c.Name == "Mystery Orb").Kind);
    }

    [Fact]
    public void Untiered_sections_and_hide_actions_are_kept()
    {
        var doc = FilterDocument.Parse(Template);
        Retierer.Apply(doc, Prices(("Fracturing Orb", 0.001)), Settings());

        // gems->special is not in the settings: its Fracturing Orb line is untouched.
        Assert.Equal(["Fracturing Orb"], Block(doc, "gems->special", "c").BaseTypes);
        var c = Block(doc, "currency", "c");
        Assert.Equal("Hide", c.Action);
        Assert.Equal(["Chaos Orb", "Fracturing Orb", "Mystery Orb"], c.BaseTypes);
    }

    [Fact]
    public void Chaos_orb_counts_as_one_chaos_despite_rounding()
    {
        var doc = FilterDocument.Parse(Template);
        Retierer.Apply(doc, Prices(("Chaos Orb", 0.9998 / 25)), Settings());
        Assert.Contains("Chaos Orb", Block(doc, "currency", "b").BaseTypes);
    }

    [Fact]
    public void Locked_items_do_not_move()
    {
        var doc = FilterDocument.Parse(Template);
        var settings = Settings();
        settings.Locked.Add("thaumaturgic flux (level 20)");
        Retierer.Apply(doc, Prices(("Thaumaturgic Flux (Level 20)", 0.001)), settings);
        Assert.Contains("Thaumaturgic Flux (Level 20)", Block(doc, "currency", "s").BaseTypes);
    }

    [Fact]
    public void Unpriced_items_can_be_sent_to_the_lowest_tier()
    {
        var doc = FilterDocument.Parse(Template);
        var settings = Settings();
        settings.UnpricedToLowest = true;
        Retierer.Apply(doc, Prices(), settings);
        Assert.Equal(["Chaos Orb", "Fracturing Orb", "Mystery Orb", "Orb of Annulment", "Thaumaturgic Flux (Level 20)"],
            Block(doc, "currency", "c").BaseTypes);
        Assert.True(Block(doc, "currency", "s").Commented);
    }

    [Fact]
    public void Untouched_file_round_trips_byte_for_byte()
    {
        var bytes = new byte[] { 0xEF, 0xBB, 0xBF }.Concat(System.Text.Encoding.UTF8.GetBytes(Template)).ToArray();
        var doc = FilterDocument.Parse(bytes);
        Assert.Equal(bytes, doc.ToBytes());
    }

    [Fact]
    public void Generated_header_is_replaced_on_the_next_run()
    {
        var doc = FilterDocument.Parse(Template);
        doc.SetGeneratedHeader(["first run"]);
        doc.SetGeneratedHeader(["second run"]);
        var text = doc.ToText();
        Assert.StartsWith("# [HWFilterAuto]\r\n# second run\r\n# [/HWFilterAuto]\r\n\r\n# header", text);
        Assert.DoesNotContain("first run", text);
    }
}
