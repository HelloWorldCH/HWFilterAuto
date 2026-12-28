using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using HWFilterAuto.Core;
using HWFilterAuto.Core.Filter;
using HWFilterAuto.Core.Pricing;
using HWFilterAuto.Core.Tiering;
using Microsoft.Win32;

namespace HWFilterAuto;

public partial class MainWindow : Window
{
    private const string AllCategories = "ทุกหมวด";
    private static readonly string[] KindFilters = ["เฉพาะที่ย้าย tier", "ทุกอย่างที่มีราคา", "ไม่มีราคา (คง tier เดิม)", "ล็อกไว้", "ซื้อขายน้อย (คง tier เดิม)", "ทั้งหมด"];
    private static readonly TimeSpan PriceReuse = TimeSpan.FromMinutes(10);

    private readonly AppSettings _settings;
    private readonly ObservableCollection<ResultRow> _rows = [];
    private readonly ObservableCollection<UnknownRow> _unknown = [];
    private readonly ObservableCollection<HiddenRow> _hidden = [];
    private List<TierRow> _generalRows = [];
    private List<TierRow> _uniqueRows = [];
    private PriceBook? _lastPrices;

    public MainWindow()
    {
        InitializeComponent();
        Title = $"HWFilterAuto {FilterGenerator.Version}";
        LogPathText.Text = "ไฟล์ log: " + AppLog.Folder;
        LogBox.Text = string.Join(Environment.NewLine, AppLog.Session) + Environment.NewLine;
        AppLog.Written += line => Dispatcher.BeginInvoke(() => LogBox.AppendText(line + Environment.NewLine));
        _settings = AppSettings.Load();

        ResultGrid.ItemsSource = _rows;
        UnknownGrid.ItemsSource = _unknown;
        HiddenGrid.ItemsSource = _hidden;
        HiddenWarnUnitBox.ItemsSource = new[] { "div", "c", "ex" };
        CollectionViewSource.GetDefaultView(_rows).Filter = FilterRow;
        KindBox.ItemsSource = KindFilters;
        KindBox.SelectedIndex = 0;
        CategoryBox.ItemsSource = new[] { AllCategories };
        CategoryBox.SelectedIndex = 0;

        FolderBox.Text = _settings.FilterFolder is { Length: > 0 } folder && Directory.Exists(folder)
            ? folder
            : AppSettings.DefaultFilterFolder;
        LoadTemplates(_settings.TemplatePath);
        if (!string.IsNullOrWhiteSpace(_settings.OutputName))
            OutputNameBox.Text = _settings.OutputName;

        LoadThresholds();
        Tabs.SelectedItem = SettingsTab;
        Loaded += async (_, _) => await LoadLeaguesAsync();
        Closing += (_, _) => TrySaveSettings();
    }

    // ---------- leagues ----------

    private async Task LoadLeaguesAsync()
    {
        RefreshLeaguesButton.IsEnabled = false;
        SetStatus("กำลังโหลดรายชื่อลีคจาก poe.ninja…");
        try
        {
            using var ninja = new PoeNinjaClient();
            var leagues = await ninja.GetLeaguesAsync();
            LeagueBox.ItemsSource = leagues;
            LeagueBox.SelectedItem = leagues.FirstOrDefault(l => l.Name == _settings.League)
                                     ?? leagues.FirstOrDefault(l => !l.Old && !l.Hardcore)
                                     ?? leagues.FirstOrDefault();
            SetStatus("พร้อม — เลือกลีคกับ Filter ต้นแบบ แล้วกด \"ดึงราคาและสร้าง Filter\"");
        }
        catch (Exception ex)
        {
            SetStatus("โหลดรายชื่อลีคไม่ได้: " + ex.Message);
            Log("โหลดรายชื่อลีคไม่ได้: " + ex);
        }
        finally
        {
            RefreshLeaguesButton.IsEnabled = true;
        }
    }

    private async void RefreshLeagues_Click(object sender, RoutedEventArgs e) => await LoadLeaguesAsync();

    // ---------- template and folder ----------

    private void LoadTemplates(string? select)
    {
        var folder = FolderBox.Text.Trim();
        var items = new List<TemplateItem>();
        if (Directory.Exists(folder))
        {
            items.AddRange(new DirectoryInfo(folder).GetFiles("*.filter")
                .OrderByDescending(f => f.LastWriteTimeUtc)
                .Select(f => new TemplateItem(f.FullName)));
        }
        if (select is not null && File.Exists(select)
            && !items.Any(i => string.Equals(i.Path, select, StringComparison.OrdinalIgnoreCase)))
        {
            items.Insert(0, new TemplateItem(select));
        }

        var outputName = OutputNameBox.Text;
        TemplateBox.ItemsSource = items;
        TemplateBox.SelectedItem = items.FirstOrDefault(i => string.Equals(i.Path, select, StringComparison.OrdinalIgnoreCase))
                                   ?? items.FirstOrDefault(i => !i.Name.EndsWith("_auto.filter", StringComparison.OrdinalIgnoreCase))
                                   ?? items.FirstOrDefault();
        if (TemplateBox.SelectedItem is null)
            OutputNameBox.Text = outputName;
    }

    private void TemplateBox_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (TemplateBox.SelectedItem is TemplateItem item)
            OutputNameBox.Text = AppSettings.DefaultOutputName(item.Path);
    }

    private void FolderBox_LostFocus(object sender, RoutedEventArgs e) =>
        LoadTemplates((TemplateBox.SelectedItem as TemplateItem)?.Path);

    private void BrowseFolder_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = "โฟลเดอร์ที่เก็บ Filter ของ Path of Exile 2" };
        if (Directory.Exists(FolderBox.Text))
            dialog.InitialDirectory = FolderBox.Text;
        if (dialog.ShowDialog(this) == true)
        {
            FolderBox.Text = dialog.FolderName;
            LoadTemplates((TemplateBox.SelectedItem as TemplateItem)?.Path);
        }
    }

    private void BrowseTemplate_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog
        {
            Title = "เลือก Filter ต้นแบบ",
            Filter = "Loot filter (*.filter)|*.filter|ทุกไฟล์|*.*",
        };
        if (Directory.Exists(FolderBox.Text))
            dialog.InitialDirectory = FolderBox.Text;
        if (dialog.ShowDialog(this) == true)
            LoadTemplates(dialog.FileName);
    }

    private void OpenFolder_Click(object sender, RoutedEventArgs e)
    {
        if (Directory.Exists(FolderBox.Text))
            Process.Start(new ProcessStartInfo { FileName = FolderBox.Text, UseShellExecute = true });
    }

    // ---------- thresholds ----------

    private void LoadThresholds()
    {
        _generalRows = TierRow.From(_settings.Tiers.Profiles[TierSettings.GeneralProfile]);
        _uniqueRows = TierRow.From(_settings.Tiers.Profiles[TierSettings.UniquesProfile]);
        GeneralTiers.ItemsSource = _generalRows;
        UniqueTiers.ItemsSource = _uniqueRows;
        MinListingsBox.Text = _settings.Tiers.MinListings.ToString(CultureInfo.InvariantCulture);
        MinTradedBox.Text = _settings.Tiers.MinTraded.ToString("0.##", CultureInfo.InvariantCulture);
        UnpricedLowestBox.IsChecked = _settings.Tiers.UnpricedToLowest;
        HiddenWarnBox.Text = _settings.Tiers.HiddenWarnMin.ToString("0.###", CultureInfo.InvariantCulture);
        HiddenWarnUnitBox.SelectedItem = Rates.ShortName(_settings.Tiers.HiddenWarnUnit);
        RescueHiddenBox.IsChecked = _settings.Tiers.RescueHidden;
    }

    /// <summary>Copies the window's fields into the settings; returns an error message, or null.</summary>
    private string? ReadInputs()
    {
        foreach (var row in _generalRows.Concat(_uniqueRows))
        {
            if (row.IsLast)
                continue;
            if (!TryParseNumber(row.Value, out var value) || value < 0)
                return $"เกณฑ์ราคา {row.Rule.Label} ไม่ใช่ตัวเลข: \"{row.Value}\"";
            row.Rule.Min = value;
            row.Rule.Unit = TierRow.ParseUnit(row.Unit);
        }

        if (!int.TryParse(MinListingsBox.Text.Trim(), out var minListings) || minListings < 0)
            return "จำนวนคนขายขั้นต่ำต้องเป็นตัวเลข";
        _settings.Tiers.MinListings = minListings;
        if (!TryParseNumber(MinTradedBox.Text, out var minTraded) || minTraded < 0)
            return "จำนวนที่ซื้อขายขั้นต่ำต้องเป็นตัวเลข";
        _settings.Tiers.MinTraded = minTraded;
        _settings.Tiers.UnpricedToLowest = UnpricedLowestBox.IsChecked == true;
        if (!TryParseNumber(HiddenWarnBox.Text, out var warnMin) || warnMin < 0)
            return "ราคาที่ถือว่าแพงต้องเป็นตัวเลข";
        _settings.Tiers.HiddenWarnMin = warnMin;
        _settings.Tiers.HiddenWarnUnit = TierRow.ParseUnit(HiddenWarnUnitBox.SelectedItem as string ?? "c");
        _settings.Tiers.RescueHidden = RescueHiddenBox.IsChecked == true;
        _settings.FilterFolder = FolderBox.Text.Trim();
        _settings.TemplatePath = (TemplateBox.SelectedItem as TemplateItem)?.Path;
        _settings.OutputName = OutputNameBox.Text.Trim();
        if (LeagueBox.SelectedItem is LeagueInfo league)
            _settings.League = league.Name;
        return null;
    }

    private void TrySaveSettings()
    {
        try
        {
            if (ReadInputs() is null)
                _settings.Save();
        }
        catch (Exception ex)
        {
            Log("บันทึกการตั้งค่าไม่ได้: " + ex.Message);
        }
    }

    private static bool TryParseNumber(string text, out double value) =>
        double.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out value)
        || double.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.CurrentCulture, out value);

    // ---------- generate ----------

    private async void Generate_Click(object sender, RoutedEventArgs e)
    {
        if (ReadInputs() is { } error)
        {
            MessageBox.Show(this, error, "HWFilterAuto", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        if (LeagueBox.SelectedItem is not LeagueInfo league)
        {
            MessageBox.Show(this, "ยังไม่ได้เลือกลีค", "HWFilterAuto", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        if (TemplateBox.SelectedItem is not TemplateItem template || !File.Exists(template.Path))
        {
            MessageBox.Show(this, "ยังไม่ได้เลือก Filter ต้นแบบ", "HWFilterAuto", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }

        var outputName = OutputNameBox.Text.Trim();
        if (outputName.Length == 0 || outputName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
        {
            MessageBox.Show(this, "ชื่อไฟล์ที่จะสร้างไม่ถูกต้อง", "HWFilterAuto", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        if (!outputName.EndsWith(".filter", StringComparison.OrdinalIgnoreCase))
            outputName += ".filter";
        var outputPath = Path.Combine(Path.GetDirectoryName(template.Path)!, outputName);

        if (!ConfirmOverwrite(outputPath, template.Path))
            return;

        TrySaveSettings();
        GenerateButton.IsEnabled = false;
        try
        {
            var prices = _lastPrices;
            if (prices is null || prices.League != league.Name || DateTimeOffset.Now - prices.FetchedAt > PriceReuse)
            {
                SetStatus($"กำลังดึงราคาลีค {league.DisplayName} จาก poe.ninja…");
                var progress = new Progress<string>(SetStatus);
                using var ninja = new PoeNinjaClient();
                prices = await ninja.GetPriceBookAsync(league.Name, progress);
                _lastPrices = prices;
                Log($"ดึงราคา {league.Name}: {prices.Exchange.Count} currency/ของ stack, {prices.Listings.Count} unique/tablet");
                foreach (var warning in prices.Warnings)
                    Log("  เตือน: " + warning);
            }
            else
            {
                Log($"ใช้ราคาเดิมที่ดึงไว้เมื่อ {prices.FetchedAt:HH:mm} (ไม่เกิน {PriceReuse.TotalMinutes:0} นาที)");
            }

            SetStatus("กำลังสร้าง Filter…");
            var tiers = _settings.Tiers;
            Log($"สร้างจาก {template.Path} → {outputPath} | ลีค {league.Name} | unique ≥ {tiers.MinListings} listing, exchange ≥ {tiers.MinTraded:0.##} ชิ้น | เตือน ≥ {HiddenAudit.WarnLabel(tiers)} | กันซ่อน {(tiers.RescueHidden ? "เปิด" : "ปิด")} | ล็อก {tiers.Locked.Count}");
            var result = await Task.Run(() => FilterGenerator.Generate(template.Path, outputPath, prices, tiers));
            ShowResult(result);
            Tabs.SelectedItem = ResultsTab;

            var rates = prices.Rates;
            var stillHidden = result.Hidden.Count(h => !h.Rescued);
            var warn = HiddenAudit.WarnLabel(_settings.Tiers);
            var hiddenNote = result.Hidden.Count == 0
                ? $"  |  ไม่มีของราคา ≥ {warn} ที่ถูกซ่อน"
                : stillHidden == 0
                    ? $"  |  ⚠ ต้นแบบซ่อนของราคา ≥ {warn} อยู่ {result.Hidden.Count} ชิ้น — เปิดให้แสดงแล้ว (ดูแท็บ ของแพงที่ถูกซ่อน)"
                    : $"  |  ⚠ ของราคา ≥ {warn} {stillHidden} ชิ้นจะถูกซ่อนในเกม (ดูแท็บ ของแพงที่ถูกซ่อน)";
            SetStatus($"สร้างแล้ว: {Path.GetFileName(result.OutputPath)} — ย้าย {result.Retier.Moved} ไอเทม  |  1 div = {rates.ExaltedPerDivine:0.#} ex = {rates.ChaosPerDivine:0.#} c{hiddenNote}  |  ในเกม: Options → Game → Item Filter → เลือกไฟล์นี้");
            var thin = result.Retier.Changes.Where(c => c.Kind == TierChangeKind.ThinVolume).ToList();
            if (thin.Count > 0)
                Log($"ซื้อขายน้อย คง tier เดิม {thin.Count} ไอเทม: " + string.Join(", ", thin.Take(15).Select(c => $"{c.Name} {rates.Format(c.Price!.Divine)} (~{c.Price.Traded:0.#} ชิ้น)")));
            foreach (var h in result.Hidden)
                Log($"ซ่อนของแพง: {h.Name} ({rates.Format(h.Price.Divine)}) [{h.Reason}] บรรทัด {h.HiddenByLine}: {h.HiddenByHeader} → {(h.Rescued ? $"แสดงแล้วด้วยสีของ {h.RescueTier}" : "ยังถูกซ่อน")}");
            Log($"เขียน {result.OutputPath} (จากต้นแบบ {template.Path})");
            if (result.BackupPath is not null)
                Log($"สำรองไฟล์เดิมไว้ที่ {result.BackupPath}");
        }
        catch (Exception ex)
        {
            SetStatus("ผิดพลาด: " + ex.Message + " (รายละเอียดในแท็บ Log)");
            Log("ผิดพลาด: " + ex);
        }
        finally
        {
            GenerateButton.IsEnabled = true;
        }
    }

    /// <summary>Asks before overwriting a filter this program did not write (a hand-made or downloaded one).</summary>
    private bool ConfirmOverwrite(string outputPath, string templatePath)
    {
        if (!File.Exists(outputPath))
            return true;
        var same = string.Equals(Path.GetFullPath(outputPath), Path.GetFullPath(templatePath), StringComparison.OrdinalIgnoreCase);
        string? firstLine;
        using (var reader = new StreamReader(outputPath))
            firstLine = reader.ReadLine();
        if (firstLine?.Trim() == FilterDocument.HeaderStart && !same)
            return true;

        var message = same
            ? $"ไฟล์ที่จะสร้างคือไฟล์ต้นแบบเอง ({Path.GetFileName(outputPath)})\nจะเขียนทับและสำรองของเดิมเป็น .bak — ทำต่อไหม?"
            : $"มีไฟล์ {Path.GetFileName(outputPath)} อยู่แล้ว และไม่ได้สร้างจากโปรแกรมนี้\nเขียนทับไหม?";
        return MessageBox.Show(this, message, "HWFilterAuto", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes;
    }

    private void ShowResult(GenerateResult result)
    {
        var rates = result.Prices.Rates;
        var settings = _settings.Tiers;

        _rows.Clear();
        foreach (var change in result.Retier.Changes
                     .OrderBy(c => c.Kind == TierChangeKind.Moved ? 0 : 1)
                     .ThenByDescending(c => c.Price?.Divine ?? -1))
        {
            _rows.Add(new ResultRow
            {
                Category = change.TypeLabel,
                Name = change.Name,
                PriceValue = change.Price?.Divine ?? -1,
                PriceText = change.Price is null ? "—" : rates.Format(change.Price.Divine),
                From = change.OldTier,
                To = change.NewTier,
                Shown = change.NewShown ? "แสดง" : "ซ่อน",
                Status = DescribeChange(change, settings),
                Source = (change.Price is null ? ""
                    : change.Price.Source == change.Name ? change.Price.Category
                    : $"{change.Price.Source} ({change.Price.Category})")
                    + (change.Kind == TierChangeKind.ThinVolume ? $" · ซื้อขายแค่ ~{change.Price!.Traded:0.#} ชิ้น" : ""),
                Kind = change.Kind,
                HasPrice = change.Price is not null,
            });
        }

        _unknown.Clear();
        var hiddenNames = result.Hidden.Where(h => h.Reason == HiddenReason.NotInFilter).Select(h => h.Name).ToHashSet(StringComparer.Ordinal);
        var warnDivine = rates.ToDivine(settings.HiddenWarnMin, settings.HiddenWarnUnit) * (1 - Retierer.Tolerance);
        foreach (var item in result.Retier.NotInTemplate)
        {
            _unknown.Add(new UnknownRow
            {
                Category = item.Category,
                Name = item.Key,
                PriceValue = item.Divine,
                PriceText = rates.Format(item.Divine),
                Shown = hiddenNames.Contains(item.Key) ? "⚠ ถูกซ่อน" : item.Divine >= warnDivine ? "แสดง" : "— (ถูกกว่าเกณฑ์เตือน)",
                Source = item.Source == item.Key ? "" : item.Source,
            });
        }

        _hidden.Clear();
        foreach (var h in result.Hidden)
        {
            _hidden.Add(new HiddenRow
            {
                Name = h.Rarity == Rarity.Unique ? $"{h.Name} (Unique)" : h.Name,
                PriceValue = h.Price.Divine,
                PriceText = rates.Format(h.Price.Divine),
                Source = h.Price.Source == h.Name ? h.TypeLabel : $"{h.Price.Source} ({h.TypeLabel})",
                HiddenBy = $"{h.Reason switch
                {
                    HiddenReason.OwnBlock => "tier ของมันเองตั้งเป็น Hide",
                    HiddenReason.NotInFilter => "ไม่มีชื่อใน Filter ต้นแบบ และ block ทั่วไปซ่อนไว้",
                    _ => "block อื่นที่อยู่ก่อนซ่อนไว้",
                }} · บรรทัด {h.HiddenByLine}: {h.HiddenByHeader}",
                Outcome = h.Rescued ? $"แสดงแล้ว (สีของ {(h.RescueTier.Length > 0 ? h.RescueTier : "block เดิม")})"
                    : h.Reason == HiddenReason.NotInFilter ? "ยังถูกซ่อน — อัปเดต Filter ต้นแบบจาก FilterBlade"
                    : "ยังถูกซ่อน",
            });
        }
        var warnText = HiddenAudit.WarnLabel(_settings.Tiers);
        HiddenTab.Header = result.Hidden.Count > 0 ? $"ของแพงที่ถูกซ่อน ({result.Hidden.Count})" : "ของแพงที่ถูกซ่อน";
        HiddenHint.Text = result.Hidden.Count == 0
            ? $"ไม่พบของราคา ≥ {warnText} ที่ถูก Filter ซ่อน"
            : $"ของราคา ≥ {warnText} ที่ Filter ต้นแบบจะซ่อน (จำลองของดรอปปกติในแมพ area level 80 แล้วไล่ block จากบนลงล่างแบบเดียวกับเกม) — ถ้าไม่ได้ตั้งใจ แก้ใน FilterBlade ให้ tier หรือ block ที่บอกไว้เป็น Show หรือเปิดตัวเลือก \"แสดงของพวกนี้เสมอ\"";

        var categories = new List<string> { AllCategories };
        categories.AddRange(_rows.Select(r => r.Category).Distinct());
        var selected = CategoryBox.SelectedItem as string;
        CategoryBox.ItemsSource = categories;
        CategoryBox.SelectedItem = selected is not null && categories.Contains(selected) ? selected : AllCategories;
        RefreshRows();
    }

    private static string DescribeChange(TierChange change, TierSettings settings)
    {
        switch (change.Kind)
        {
            case TierChangeKind.Same:
                return "ตรงแล้ว";
            case TierChangeKind.NoPrice:
                return "ไม่มีราคา";
            case TierChangeKind.Locked:
                return "ล็อก";
            case TierChangeKind.ThinVolume:
                return "ซื้อขายน้อย";
        }

        if (change.Price is null)
            return "↓ ไม่มีราคา";
        if (!settings.Types.TryGetValue(change.Type, out var rule) || !settings.Profiles.TryGetValue(rule.Profile, out var profile))
            return "ย้าย";
        var oldIndex = profile.Tiers.FindIndex(t => t.Label == change.OldTier);
        var newIndex = profile.Tiers.FindIndex(t => t.Label == change.NewTier);
        if (oldIndex < 0 || newIndex < 0)
            return "ย้าย";
        return newIndex < oldIndex ? "↑ ขึ้น" : "↓ ลง";
    }

    // ---------- result list ----------

    private bool FilterRow(object item)
    {
        if (item is not ResultRow row)
            return false;

        var ok = KindBox.SelectedIndex switch
        {
            0 => row.Kind == TierChangeKind.Moved,
            1 => row.HasPrice,
            2 => row.Kind == TierChangeKind.NoPrice,
            3 => row.Kind == TierChangeKind.Locked,
            4 => row.Kind == TierChangeKind.ThinVolume,
            _ => true,
        };
        if (!ok)
            return false;
        if (CategoryBox.SelectedItem is string category && category != AllCategories && row.Category != category)
            return false;
        var search = SearchBox.Text.Trim();
        return search.Length == 0 || row.Name.Contains(search, StringComparison.OrdinalIgnoreCase);
    }

    private void ResultFilter_Changed(object sender, RoutedEventArgs e)
    {
        if (IsLoaded)
            RefreshRows();
    }

    private void RefreshRows()
    {
        var view = CollectionViewSource.GetDefaultView(_rows);
        view.Refresh();
        CountText.Text = _rows.Count == 0 ? "" : $"{view.Cast<object>().Count()} จาก {_rows.Count} รายการ";
    }

    private void ToggleLock_Click(object sender, RoutedEventArgs e)
    {
        var names = ResultGrid.SelectedItems.OfType<ResultRow>().Select(r => r.Name).Distinct().ToList();
        if (names.Count == 0)
            return;
        var locked = _settings.Tiers.Locked;
        foreach (var name in names)
        {
            var existing = locked.FindIndex(l => string.Equals(l, name, StringComparison.OrdinalIgnoreCase));
            if (existing >= 0)
                locked.RemoveAt(existing);
            else
                locked.Add(name);
        }
        TrySaveSettings();
        SetStatus($"ล็อกอยู่ {locked.Count} ไอเทม — กดสร้างใหม่เพื่อให้มีผล");
        Log("รายการล็อก: " + string.Join(", ", locked));
    }

    private void CopyName_Click(object sender, RoutedEventArgs e)
    {
        var names = ResultGrid.SelectedItems.OfType<ResultRow>().Select(r => r.Name).Distinct().ToList();
        if (names.Count > 0)
            Clipboard.SetText(string.Join(Environment.NewLine, names));
    }

    // ---------- helpers ----------

    private void SetStatus(string text) => StatusText.Text = text;

    private static void Log(string text) => AppLog.Write(text);

    private void ExportLog_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new SaveFileDialog
        {
            Title = "ส่งออก Log",
            FileName = $"HWFilterAuto-log-{DateTime.Now:yyyyMMdd-HHmm}.zip",
            Filter = "Zip (*.zip)|*.zip",
            InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
        };
        if (dialog.ShowDialog(this) != true)
            return;
        try
        {
            TrySaveSettings();
            AppLog.Export(dialog.FileName);
            SetStatus("ส่งออก Log แล้ว: " + dialog.FileName + " — ส่งไฟล์นี้ให้ผู้พัฒนาได้เลย");
            Process.Start(new ProcessStartInfo { FileName = "explorer.exe", Arguments = $"/select,\"{dialog.FileName}\"", UseShellExecute = true });
        }
        catch (Exception ex)
        {
            SetStatus("ส่งออก Log ไม่ได้: " + ex.Message);
            AppLog.Error("export log", ex);
        }
    }

    private void OpenLogFolder_Click(object sender, RoutedEventArgs e)
    {
        Directory.CreateDirectory(AppLog.Folder);
        Process.Start(new ProcessStartInfo { FileName = AppLog.Folder, UseShellExecute = true });
    }

    private sealed record TemplateItem(string Path)
    {
        public string Name => System.IO.Path.GetFileName(Path);

        public override string ToString() => Name;
    }
}

/// <summary>One threshold line in the window.</summary>
public sealed class TierRow
{
    private static readonly string[] UnitNames = ["div", "c", "ex"];

    public required TierRule Rule { get; init; }

    public required bool IsLast { get; init; }

    public string Caption => IsLast ? Rule.Label : Rule.Label + " ≥";

    public string Value { get; set; } = "";

    public string Unit { get; set; } = "div";

    public string[] Units => UnitNames;

    public string RestText => "ราคาต่ำกว่านั้นทั้งหมด";

    public Visibility EditorVisibility => IsLast ? Visibility.Collapsed : Visibility.Visible;

    public Visibility RestVisibility => IsLast ? Visibility.Visible : Visibility.Collapsed;

    public static List<TierRow> From(TierProfile profile) =>
        profile.Tiers.Select((rule, i) => new TierRow
        {
            Rule = rule,
            IsLast = i == profile.Tiers.Count - 1,
            Value = rule.Min?.ToString("0.###", CultureInfo.InvariantCulture) ?? "",
            Unit = Rates.ShortName(rule.Unit),
        }).ToList();

    public static CurrencyUnit ParseUnit(string unit) => unit switch
    {
        "c" => CurrencyUnit.Chaos,
        "ex" => CurrencyUnit.Exalted,
        _ => CurrencyUnit.Divine,
    };
}

public sealed class ResultRow
{
    public string Category { get; init; } = "";
    public string Name { get; init; } = "";
    public string PriceText { get; init; } = "";
    public double PriceValue { get; init; }
    public string From { get; init; } = "";
    public string To { get; init; } = "";
    public string Shown { get; init; } = "";
    public string Status { get; init; } = "";
    public string Source { get; init; } = "";
    public TierChangeKind Kind { get; init; }
    public bool HasPrice { get; init; }
}

public sealed class HiddenRow
{
    public string Name { get; init; } = "";
    public string PriceText { get; init; } = "";
    public double PriceValue { get; init; }
    public string Source { get; init; } = "";
    public string HiddenBy { get; init; } = "";
    public string Outcome { get; init; } = "";
}

public sealed class UnknownRow
{
    public string Category { get; init; } = "";
    public string Name { get; init; } = "";
    public string Shown { get; init; } = "";
    public string PriceText { get; init; } = "";
    public double PriceValue { get; init; }
    public string Source { get; init; } = "";
}
