namespace BigBlueFish.Management;

/// <summary>管理管道向上层应用索取的状态与操作。Phase 1 只要求状态与窗口控制。</summary>
public interface IManagementApp
{
    string AppVersion { get; }
    string Edition { get; }

    /// <summary>返回 app.status 的结果对象，需可被 System.Text.Json 序列化。</summary>
    object GetStatus();

    void Show();
    void Hide();
    void Quit();
    void ResetPosition();

    /// <summary>打开 Agent 对话输入框；Agent 未启用或不可用时返回 false。</summary>
    bool OpenInput();

    ModelInstallService Models { get; }

    IAgentController? Agent { get; }
}

public static class ManagementProtocol
{
    public const int Version = 1;
    public const int MaxLineBytes = 1024 * 1024;

    public const int ErrorParse = -32700;
    public const int ErrorInvalidRequest = -32600;
    public const int ErrorNotInitialized = -32002;
    public const int ErrorMethodNotFound = -32601;
    public const int ErrorUnauthorized = 401;
    public const int ErrorModelUnverified = 4090;

    // 基础能力；agent 在应用实现了 IAgentController 时动态追加。
    public static readonly string[] BaseCapabilities =
    [
        "app",
        "model",
    ];
}
