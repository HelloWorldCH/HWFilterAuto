using System.Windows;
using System.Windows.Threading;

namespace HWFilterAuto;

public partial class App : Application
{
    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        AppLog.Start(e.Args.Length > 0 ? "command line" : "window");
        AppDomain.CurrentDomain.UnhandledException += (_, args) =>
            AppLog.Write($"CRASH: {args.ExceptionObject}");
        TaskScheduler.UnobservedTaskException += (_, args) =>
        {
            AppLog.Error("background task", args.Exception);
            args.SetObserved();
        };
        DispatcherUnhandledException += OnDispatcherUnhandledException;

        if (e.Args.Length > 0)
        {
            ShutdownMode = ShutdownMode.OnExplicitShutdown;
            AppLog.Write("args: " + string.Join(" ", e.Args));
            var code = await Cli.RunAsync(e.Args);
            AppLog.Write($"exit code {code}");
            Shutdown(code);
            return;
        }

        var window = new MainWindow();
        MainWindow = window;
        window.Show();
    }

    private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        AppLog.Error("unhandled", e.Exception);
        MessageBox.Show(
            $"เกิดข้อผิดพลาด: {e.Exception.Message}\n\nรายละเอียดอยู่ในไฟล์ log — กด \"ส่งออก Log\" ในแท็บ Log แล้วส่งไฟล์ zip มาให้ผู้พัฒนาได้",
            "HWFilterAuto",
            MessageBoxButton.OK,
            MessageBoxImage.Error);
        e.Handled = true;
    }
}
