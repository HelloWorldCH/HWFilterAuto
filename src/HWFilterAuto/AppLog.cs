using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;
using HWFilterAuto.Core;

namespace HWFilterAuto;

/// <summary>
/// The program's log file: logs\HWFilterAuto-yyyy-MM-dd.log next to the settings file, kept 14 days.
/// <see cref="Export"/> zips the logs, the settings and some system facts for a bug report.
/// </summary>
public static class AppLog
{
    private static readonly object Gate = new();
    private static readonly UTF8Encoding Utf8 = new(false);

    public static string Folder { get; } = Path.Combine(Path.GetDirectoryName(AppSettings.SettingsPath)!, "logs");

    public static string CurrentFile => Path.Combine(Folder, $"HWFilterAuto-{DateTime.Now:yyyy-MM-dd}.log");

    private static readonly List<string> SessionLines = [];

    /// <summary>Raised for every line written, so the window can show it too.</summary>
    public static event Action<string>? Written;

    /// <summary>The lines written since the program started (the window opens after the first ones).</summary>
    public static IReadOnlyList<string> Session
    {
        get
        {
            lock (Gate)
                return SessionLines.ToList();
        }
    }

    public static void Start(string mode)
    {
        try
        {
            Directory.CreateDirectory(Folder);
            foreach (var old in Directory.GetFiles(Folder, "HWFilterAuto-*.log"))
            {
                if (File.GetLastWriteTime(old) < DateTime.Now.AddDays(-14))
                    File.Delete(old);
            }
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }

        Write("");
        Write($"===== HWFilterAuto {FilterGenerator.Version} ({mode}) =====");
        foreach (var line in SystemInfo())
            Write(line);
    }

    public static void Write(string text)
    {
        var line = text.Length == 0 ? "" : $"[{DateTime.Now:HH:mm:ss}] {text}";
        lock (Gate)
        {
            if (line.Length > 0)
                SessionLines.Add(line);
            try
            {
                File.AppendAllText(CurrentFile, line + Environment.NewLine, Utf8);
            }
            catch (IOException)
            {
                // Logging must never stop the program (disk full, file locked by an editor...).
            }
            catch (UnauthorizedAccessException)
            {
            }
        }
        if (line.Length > 0)
            Written?.Invoke(line);
    }

    public static void Error(string what, Exception ex) => Write($"ERROR {what}: {ex}");

    /// <summary>Writes a zip with every log file, the settings and system facts; returns its path.</summary>
    public static void Export(string zipPath)
    {
        Write("ส่งออก log ไปที่ " + zipPath);
        lock (Gate)
        {
            if (File.Exists(zipPath))
                File.Delete(zipPath);
            using var zip = ZipFile.Open(zipPath, ZipArchiveMode.Create);
            if (Directory.Exists(Folder))
            {
                foreach (var file in Directory.GetFiles(Folder, "HWFilterAuto-*.log").Order())
                    zip.CreateEntryFromFile(file, "logs/" + Path.GetFileName(file));
            }
            if (File.Exists(AppSettings.SettingsPath))
                zip.CreateEntryFromFile(AppSettings.SettingsPath, "settings.json");
            var info = zip.CreateEntry("system.txt");
            using var writer = new StreamWriter(info.Open(), Utf8);
            foreach (var line in SystemInfo())
                writer.WriteLine(line);
        }
    }

    private static IEnumerable<string> SystemInfo()
    {
        yield return $"OS       : {RuntimeInformation.OSDescription} ({RuntimeInformation.OSArchitecture})";
        yield return $".NET     : {RuntimeInformation.FrameworkDescription}";
        yield return $"Culture  : {System.Globalization.CultureInfo.CurrentCulture.Name}";
        yield return $"Exe      : {Environment.ProcessPath}";
        yield return $"Settings : {AppSettings.SettingsPath}";
        yield return $"Filters  : {AppSettings.DefaultFilterFolder}";
    }
}
