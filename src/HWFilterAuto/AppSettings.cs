using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;
using HWFilterAuto.Core.Tiering;

namespace HWFilterAuto;

/// <summary>What the program remembers between runs, in %APPDATA%\HWFilterAuto\settings.json.</summary>
public sealed class AppSettings
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() },
    };

    public string? League { get; set; }

    public string? TemplatePath { get; set; }

    public string? FilterFolder { get; set; }

    public string? OutputName { get; set; }

    public TierSettings Tiers { get; set; } = TierSettings.CreateDefault();

    /// <summary>
    /// Portable mode: a HWFilterAuto.settings.json next to the exe is used instead of the one in
    /// %APPDATA%, so the exe and its settings can live together on a USB stick or in a shared folder.
    /// </summary>
    public static string SettingsPath { get; } = FindSettingsPath();

    private static string FindSettingsPath()
    {
        var portable = Path.Combine(AppContext.BaseDirectory, "HWFilterAuto.settings.json");
        if (File.Exists(portable))
            return portable;
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "HWFilterAuto", "settings.json");
    }

    /// <summary>Where Path of Exile 2 reads filters from.</summary>
    public static string DefaultFilterFolder { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "My Games", "Path of Exile 2");

    public static AppSettings Load()
    {
        AppSettings settings;
        try
        {
            settings = File.Exists(SettingsPath)
                ? JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(SettingsPath), JsonOptions) ?? new AppSettings()
                : new AppSettings();
        }
        catch (Exception)
        {
            settings = new AppSettings();
        }

        var defaults = TierSettings.CreateDefault();
        settings.Tiers ??= defaults;
        settings.Tiers.Profiles ??= [];
        settings.Tiers.Types ??= [];
        settings.Tiers.Locked ??= [];
        foreach (var (name, profile) in defaults.Profiles)
        {
            if (!settings.Tiers.Profiles.TryGetValue(name, out var saved) || saved.Tiers is not { Count: > 0 })
                settings.Tiers.Profiles[name] = profile;
        }
        settings.Tiers.AddMissingTypes();
        return settings;
    }

    public void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath)!);
        File.WriteAllText(SettingsPath, JsonSerializer.Serialize(this, JsonOptions));
    }

    /// <summary>The output name for a template: "name_auto.filter", or the template's own name if it already is an output.</summary>
    public static string DefaultOutputName(string templatePath)
    {
        var name = Path.GetFileNameWithoutExtension(templatePath);
        return name.EndsWith("_auto", StringComparison.OrdinalIgnoreCase) ? name + ".filter" : name + "_auto.filter";
    }
}
