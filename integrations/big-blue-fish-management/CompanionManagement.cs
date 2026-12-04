using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using BigBlueFish.Agent;
using BigBlueFish.Deployment;
using BigBlueFish.Management;

namespace BigBlueFish.Windows;

/// <summary>
/// FatFish 宿主管理接口：应用状态、模型安装、Agent 配置与权限代理。
/// </summary>
public partial class MainWindow : IManagementApp, IAgentController
{
    private ManagementServer? managementServer;
    private readonly object permissionGate = new();
    private readonly Dictionary<string, PermissionWaiter> permissionWaiters = new();

    private sealed class PermissionWaiter
    {
        internal required AgentPermissionRequestInfo Info { get; init; }
        internal TaskCompletionSource<string?> Completion { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public string AppVersion => typeof(MainWindow).Assembly.GetName().Version!.ToString(3);

    public string Edition => "standard";

    public ModelInstallService Models { get; } = new(Environment.CurrentDirectory);

    IAgentController? IManagementApp.Agent => this;

    internal bool ManagementMode => App.Args.Contains("--management-mode");

    public object GetStatus() => new
    {
        version = AppVersion,
        model = new
        {
            enabled = preferences.ModelEnabled,
            available = brain.ModelAvailable,
            install = Models.GetStatus(),
        },
        agent = AgentStatusCore(),
        batteryPaused = preferences.AiPausedOnBattery,
        hidden = hiddenByUser,
        puppetMode = preferences.PuppetMode,
    };

    void IManagementApp.Show() => Dispatcher.Invoke(RestoreCompanion);

    void IManagementApp.Hide() => Dispatcher.Invoke(HideCompanion);

    void IManagementApp.Quit() => Dispatcher.Invoke(() => Application.Current.Shutdown());

    void IManagementApp.ResetPosition() => Dispatcher.Invoke(() =>
    {
        Left = SystemParameters.WorkArea.Right - Width - 24;
        Top = SystemParameters.WorkArea.Bottom - Height - 24;
        SaveCompanion();
    });

    bool IManagementApp.OpenInput() => Dispatcher.Invoke(() => TryOpenMcpInput());

    /// <summary>
    /// 管理模式下右键桌宠：原版菜单不弹，改为把屏幕坐标推给 FatFish，由宿主显示自己的菜单。
    /// </summary>
    internal void NotifyManagementContextMenu(Point position)
    {
        if (managementServer is null)
        {
            return;
        }

        var screen = PointToScreen(position);
        managementServer.Broadcast(
            "app.contextMenuRequested",
            new
            {
                screenX = (int)Math.Round(screen.X),
                screenY = (int)Math.Round(screen.Y),
            }
        );
    }

    internal void StartManagementHost()
    {
        if (managementServer != null)
        {
            return;
        }

        Models.Changed = () => Dispatcher.BeginInvoke(() => brain.RefreshModelAvailability());
        managementServer = ManagementHost.StartFromArgs(App.Args, this);
        if (managementServer != null)
        {
            Closed += (_, _) => managementServer?.Dispose();
        }
    }

    private object AgentStatusCore()
    {
        var harness = HarnessCatalog.All.FirstOrDefault(item => item.Id == preferences.AgentHarnessId);
        var options = agent is null
            ? Array.Empty<object>()
            : agent.Configuration.Options.Cast<object>().ToArray();

        return new
        {
            enabled = preferences.AgentEnabled,
            harnessId = preferences.AgentHarnessId,
            harnessName = harness?.Name ?? "",
            connected = agent?.Connected == true,
            busy = agent?.Busy == true,
            changingWorkspace = agent?.ChangingWorkspace == true,
            status = agent?.Status ?? "尚未连接",
            detail = agent?.Detail ?? "",
            executablePath = agent?.ExecutablePath ?? "",
            version = agent?.Version ?? "",
            currentModel = agent?.CurrentModel ?? "",
            sessionId = agent?.SessionId ?? "",
            nextWake = agent?.NextWake,
            dailySpeech = preferences.AgentDailySpeech,
            puppetMode = preferences.PuppetMode,
            respondToClick = preferences.AgentRespondToClick,
            respondToDrag = preferences.AgentRespondToDrag,
            aiPausedOnBattery = preferences.AiPausedOnBattery,
            workspace = agent?.Workspaces.Current ?? "",
            configuration = new
            {
                revision = agent?.Configuration.Revision ?? 0,
                options,
            },
        };
    }

    object IAgentController.GetStatus() => Dispatcher.Invoke(AgentStatusCore);

    object IAgentController.GetHarnesses() => Dispatcher.Invoke(BuildHarnessList);

    object IAgentController.DetectHarnesses() => Dispatcher.Invoke(() =>
    {
        HarnessEnvironment.Refresh();
        HarnessDesktopLocator.Refresh();
        return BuildHarnessList();
    });

    private object[] BuildHarnessList()
    {
        var adapters = new AgentAdapterStore(Path.Combine(Environment.CurrentDirectory, "agent"));
        return HarnessCatalog.All
            .Select(harness =>
            {
                var detected = adapters.FindExecutable(harness) != null;
                return (object)new
                {
                    id = harness.Id,
                    name = harness.Name,
                    website = harness.Website,
                    detected,
                    requiresSetup = harness.Id == "antigravity" && !detected,
                };
            })
            .ToArray();
    }

    void IAgentController.SetEnabled(bool enabled, bool acceptPrivacy)
    {
        if (enabled && !acceptPrivacy)
        {
            throw new ArgumentException("启用 Agent 需要确认隐私提示。");
        }

        Dispatcher.Invoke(() =>
        {
            preferences.AgentEnabled = enabled;
            if (enabled)
            {
                InitializeMcp();
            }
            else
            {
                StopMcp();
            }
            SaveCompanion();
        });
    }

    void IAgentController.SelectHarness(string harnessId)
    {
        Dispatcher.Invoke(() =>
        {
            if (!HarnessCatalog.All.Any(item => item.Id == harnessId))
            {
                throw new ArgumentException("未知的 Harness。");
            }

            preferences.AgentHarnessId = harnessId;
            ConfigureAgent();
            SaveCompanion();
        });
    }

    async Task IAgentController.ConnectAsync()
    {
        await Dispatcher.InvokeAsync(() =>
        {
            preferences.AgentEnabled = true;
            InitializeMcp();
            agent?.Reconnect();
            SaveCompanion();
        }).Task;
    }

    void IAgentController.Reconnect() => Dispatcher.Invoke(() => agent?.Reconnect());

    void IAgentController.Disconnect() => Dispatcher.Invoke(() =>
    {
        preferences.AgentEnabled = false;
        StopMcp();
        SaveCompanion();
    });

    void IAgentController.NewConversation() => Dispatcher.Invoke(() => agent?.NewConversation());

    void IAgentController.Cancel() => Dispatcher.Invoke(() => agent?.Cancel());

    void IAgentController.SetPuppetMode(bool enabled, bool confirm)
    {
        if (enabled && !confirm)
        {
            throw new ArgumentException("启用提线木偶模式需要用户确认。");
        }

        Dispatcher.Invoke(() => SetPuppetMode(enabled));
    }

    object IAgentController.GetConfiguration() => Dispatcher.Invoke(() =>
    {
        var options = agent is null
            ? Array.Empty<object>()
            : agent.Configuration.Options.Cast<object>().ToArray();
        return (object)new
        {
            revision = agent?.Configuration.Revision ?? 0,
            options,
        };
    });

    async Task IAgentController.SetConfigurationAsync(string optionId, string value)
    {
        await Dispatcher.InvokeAsync(async () =>
        {
            var current = agent ?? throw new InvalidOperationException("Agent 尚未连接。");
            await current.SetConfiguration(optionId, value);
        }).Task.Unwrap();
    }

    string IAgentController.GetWorkspacePath() =>
        Dispatcher.Invoke(() => agent?.Workspaces.Current ?? "");

    async Task IAgentController.CreateWorkspaceAsync(string parentPath, string name)
    {
        await Dispatcher.InvokeAsync(async () =>
        {
            var current = agent ?? throw new InvalidOperationException("Agent 尚未连接。");
            await current.CreateWorkspace(parentPath, name);
        }).Task.Unwrap();
    }

    async Task IAgentController.OpenWorkspaceAsync(string path)
    {
        await Dispatcher.InvokeAsync(async () =>
        {
            var current = agent ?? throw new InvalidOperationException("Agent 尚未连接。");
            await current.OpenWorkspace(path);
        }).Task.Unwrap();
    }

    async Task IAgentController.ClearWorkspaceAsync(string path, bool confirm)
    {
        if (!confirm)
        {
            throw new ArgumentException("清空工作区需要确认。");
        }

        await Dispatcher.InvokeAsync(async () =>
        {
            var current = agent ?? throw new InvalidOperationException("Agent 尚未连接。");
            current.Workspaces.ValidateClear(path);
            await current.ClearWorkspace(path);
        }).Task.Unwrap();
    }

    object IAgentController.GetPersona() => Dispatcher.Invoke(() =>
    {
        var skills = agent?.Skills ?? throw new InvalidOperationException("Agent 尚未连接。");
        var path = skills.PersonaPath;
        // 只在人设文件缺失时初始化模板：Install 会重写 skills 目录，
        // 若每次打开面板都调用，会把人设重置回默认，表现为"保存了不生效"。
        if (!File.Exists(path))
        {
            skills.Install();
        }
        return (object)new
        {
            path,
            text = File.Exists(path) ? File.ReadAllText(path) : "",
        };
    });

    void IAgentController.SetPersona(string text) => Dispatcher.Invoke(() =>
    {
        var skills = agent?.Skills ?? throw new InvalidOperationException("Agent 尚未连接。");
        skills.Install();
        // 先安装技能，再写入用户文本，确保最终落盘的是用户内容
        AtomicText.Write(skills.PersonaPath, text);
    });

    AgentPermissionRequestInfo? IAgentController.GetPendingPermission()
    {
        lock (permissionGate)
        {
            return permissionWaiters.Values.Select(item => item.Info).FirstOrDefault();
        }
    }

    void IAgentController.RespondPermission(string requestId, string? optionId)
    {
        PermissionWaiter? waiter = null;
        lock (permissionGate)
        {
            if (permissionWaiters.TryGetValue(requestId, out waiter))
            {
                permissionWaiters.Remove(requestId);
            }
        }

        waiter?.Completion.TrySetResult(optionId);
    }

    private async Task<string?> RequestManagementPermissionAsync(
        AgentPermission request,
        CancellationToken token
    )
    {
        var requestId = Guid.NewGuid().ToString("N");
        var info = new AgentPermissionRequestInfo(
            requestId,
            request.Kind,
            request.Title,
            request.Detail,
            request.Options
                .Select(option => new AgentPermissionOptionInfo(option.Id, option.Name))
                .ToArray()
        );
        var waiter = new PermissionWaiter { Info = info };

        lock (permissionGate)
        {
            permissionWaiters[requestId] = waiter;
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(120));
        using var registration = timeout.Token.Register(() =>
        {
            lock (permissionGate)
            {
                permissionWaiters.Remove(requestId);
            }
            waiter.Completion.TrySetResult(null);
        });

        try
        {
            return await waiter.Completion.Task;
        }
        finally
        {
            lock (permissionGate)
            {
                permissionWaiters.Remove(requestId);
            }
        }
    }
}
