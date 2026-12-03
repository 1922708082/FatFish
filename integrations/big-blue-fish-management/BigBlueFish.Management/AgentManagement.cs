namespace BigBlueFish.Management;

public sealed record AgentPermissionOptionInfo(string Id, string Name);

public sealed record AgentPermissionRequestInfo(
    string RequestId,
    string Kind,
    string Title,
    string Detail,
    IReadOnlyList<AgentPermissionOptionInfo> Options
);

/// <summary>
/// 上游 Agent 适配层。实现放在 BigBlueFish.Windows 的 MainWindow partial 中，
/// 管理库只负责协议与转发。
/// </summary>
public interface IAgentController
{
    object GetStatus();
    object GetHarnesses();
    object DetectHarnesses();
    void SetEnabled(bool enabled, bool acceptPrivacy);
    void SelectHarness(string harnessId);
    Task ConnectAsync();
    void Reconnect();
    void Disconnect();
    void NewConversation();
    void Cancel();
    void SetPuppetMode(bool enabled, bool confirm);

    object GetConfiguration();
    Task SetConfigurationAsync(string optionId, string value);

    string GetWorkspacePath();
    Task CreateWorkspaceAsync(string parentPath, string name);
    Task OpenWorkspaceAsync(string path);
    Task ClearWorkspaceAsync(string path, bool confirm);

    object GetPersona();
    void SetPersona(string text);

    AgentPermissionRequestInfo? GetPendingPermission();
    void RespondPermission(string requestId, string? optionId);
}
