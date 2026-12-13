using No1Launcher.Services;

namespace No1Launcher.Controls;

public sealed class PerfPanel : Panel
{
    private readonly Label _title = new();
    private readonly Label _engine = new();
    private readonly Label _netTitle = new();
    private readonly Label _netValue = new();
    private readonly Label _gpuTitle = new();
    private readonly Label _gpuValue = new();
    private readonly Label _hint = new();
    private PerfReport? _report;

    public PerfPanel()
    {
        BackColor = Color.FromArgb(28, 12, 16);
        Size = new Size(520, 132);

        _title.Text = "وضعیت سیستم";
        _title.Font = new Font("Tahoma", 11, FontStyle.Bold);
        _title.ForeColor = Color.White;
        _title.SetBounds(14, 10, 280, 22);

        _engine.Text = "ENGINE";
        _engine.Font = new Font("Tahoma", 8, FontStyle.Bold);
        _engine.TextAlign = ContentAlignment.MiddleCenter;
        _engine.SetBounds(420, 10, 84, 22);

        _netTitle.Text = "شبکه تا ERP";
        _netTitle.ForeColor = Color.FromArgb(180, 180, 190);
        _netTitle.Font = new Font("Tahoma", 8);
        _netTitle.SetBounds(14, 40, 240, 18);

        _netValue.Text = "در حال سنجش...";
        _netValue.Font = new Font("Tahoma", 12, FontStyle.Bold);
        _netValue.SetBounds(14, 58, 240, 26);

        _gpuTitle.Text = "کارت گرافیک";
        _gpuTitle.ForeColor = Color.FromArgb(180, 180, 190);
        _gpuTitle.Font = new Font("Tahoma", 8);
        _gpuTitle.SetBounds(270, 40, 230, 18);

        _gpuValue.Text = "در حال سنجش...";
        _gpuValue.Font = new Font("Tahoma", 10, FontStyle.Bold);
        _gpuValue.SetBounds(270, 58, 230, 40);

        _hint.Text = "متریک‌ها از موتور Rust خوانده می‌شوند؛ اگر نباشد از C#";
        _hint.ForeColor = Color.FromArgb(140, 140, 150);
        _hint.Font = new Font("Tahoma", 7);
        _hint.SetBounds(14, 104, 490, 18);

        Controls.Add(_title);
        Controls.Add(_engine);
        Controls.Add(_netTitle);
        Controls.Add(_netValue);
        Controls.Add(_gpuTitle);
        Controls.Add(_gpuValue);
        Controls.Add(_hint);

        Paint += (_, e) =>
        {
            var color = _report?.NetworkColor ?? Color.FromArgb(90, 40, 50);
            using var pen = new Pen(color, 2);
            e.Graphics.DrawRectangle(pen, 1, 1, Width - 3, Height - 3);
        };
    }

    public void Apply(PerfReport report)
    {
        _report = report;
        _netValue.Text = report.NetworkLabel;
        _netValue.ForeColor = report.NetworkColor;
        _gpuValue.Text = report.GpuLabel;
        _gpuValue.ForeColor = report.GpuColor;

        _engine.Text = report.EngineBadge;
        _engine.BackColor = report.Engine.Equals("rust", StringComparison.OrdinalIgnoreCase)
            ? Color.FromArgb(180, 80, 30)
            : Color.FromArgb(50, 80, 140);
        _engine.ForeColor = Color.White;

        _hint.Text = report.Engine.Equals("rust", StringComparison.OrdinalIgnoreCase)
            ? "منبع: موتور Rust (no1-perf)"
            : "منبع: موتور C# موقت — بعد از بیلد Rust خودکار عوض می‌شود";
        Invalidate();
    }
}
