using No1Launcher.Models;

namespace No1Launcher;

static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();

        StationConfig config;
        try
        {
            config = MainForm.LoadConfig();
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message, "NO1", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        Application.Run(new MainForm(config));
    }
}
