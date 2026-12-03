using System.Collections.Concurrent;
using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace BigBlueFish.Management;

/// <summary>
/// 管理管道服务端：独立于 MCP 管道，只接受带启动令牌的 FatFish 宿主连接。
/// 协议为逐行 JSON-RPC 2.0。
/// </summary>
public sealed class ManagementServer : IDisposable
{
    private static readonly JsonSerializerOptions WireJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    private readonly string pipeName;
    private readonly byte[] token;
    private readonly IManagementApp app;
    private readonly CancellationTokenSource lifetime = new();
    private readonly ConcurrentDictionary<int, Task> clients = new();
    private readonly ConcurrentDictionary<int, ClientEndpoint> endpoints = new();
    private int nextClient;

    /// <summary>一个已握手的客户端连接，用于服务端主动推送通知。</summary>
    private sealed class ClientEndpoint
    {
        internal required StreamWriter Writer { get; init; }
        internal required SemaphoreSlim Gate { get; init; }
    }

    public ManagementServer(string pipeName, string token, IManagementApp app)
    {
        if (string.IsNullOrWhiteSpace(pipeName))
        {
            throw new ArgumentException("管理管道名称不能为空。", nameof(pipeName));
        }
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new ArgumentException("管理令牌不能为空。", nameof(token));
        }

        this.pipeName = pipeName;
        this.token = Encoding.UTF8.GetBytes(token);
        this.app = app;
    }

    public void Start()
    {
        _ = Task.Run(AcceptLoopAsync);
    }

    private async Task AcceptLoopAsync()
    {
        while (!lifetime.IsCancellationRequested)
        {
            NamedPipeServerStream? stream = null;
            try
            {
                stream = new NamedPipeServerStream(
                    pipeName,
                    PipeDirection.InOut,
                    16,
                    PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly
                );
                await stream.WaitForConnectionAsync(lifetime.Token);

                var id = Interlocked.Increment(ref nextClient);
                var task = HandleClientAsync(id, stream);
                clients[id] = task;
                _ = task.ContinueWith(
                    completed => clients.TryRemove(id, out _),
                    TaskScheduler.Default
                );
                stream = null; // 所有权移交给 HandleClientAsync
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (IOException)
            {
                if (!lifetime.IsCancellationRequested)
                {
                    try
                    {
                        await Task.Delay(100, lifetime.Token);
                    }
                    catch (OperationCanceledException)
                    {
                        break;
                    }
                }
            }
            finally
            {
                stream?.Dispose();
            }
        }
    }

    private async Task HandleClientAsync(int clientId, NamedPipeServerStream stream)
    {
        using var streamOwner = stream;
        using var reader = new StreamReader(
            stream,
            new UTF8Encoding(false),
            detectEncodingFromByteOrderMarks: false,
            bufferSize: 4096,
            leaveOpen: true
        );
        using var writer = new StreamWriter(
            stream,
            new UTF8Encoding(false),
            bufferSize: 4096,
            leaveOpen: true
        )
        {
            AutoFlush = true,
        };
        using var writeGate = new SemaphoreSlim(1, 1);

        var initialized = false;

        try
        {
            while (!lifetime.IsCancellationRequested)
            {
                var line = await ReadLineAsync(reader, lifetime.Token);
                if (line is null)
                {
                    return;
                }
                if (line.Length == 0)
                {
                    continue;
                }

                JsonDocument document;
                try
                {
                    document = JsonDocument.Parse(line);
                }
                catch (JsonException)
                {
                    await SendErrorAsync(writer, writeGate, null, ManagementProtocol.ErrorParse, "Invalid JSON");
                    continue;
                }

                using (document)
                {
                    var request = document.RootElement;
                    if (request.ValueKind != JsonValueKind.Object)
                    {
                        await SendErrorAsync(
                            writer,
                            writeGate,
                            null,
                            ManagementProtocol.ErrorInvalidRequest,
                            "Invalid Request"
                        );
                        continue;
                    }

                    if (
                        !request.TryGetProperty("method", out var methodValue)
                        || methodValue.ValueKind != JsonValueKind.String
                    )
                    {
                        continue;
                    }

                    var method = methodValue.GetString()!;
                    JsonElement? requestId = request.TryGetProperty("id", out var idValue)
                        ? idValue.Clone()
                        : null;

                    if (method == "management.hello")
                    {
                        if (initialized)
                        {
                            await SendErrorAsync(
                                writer,
                                writeGate,
                                requestId,
                                ManagementProtocol.ErrorInvalidRequest,
                                "已完成初始化"
                            );
                            continue;
                        }

                        if (!TryReadToken(request, out var providedToken))
                        {
                            await SendErrorAsync(
                                writer,
                                writeGate,
                                requestId,
                                ManagementProtocol.ErrorUnauthorized,
                                "缺少管理令牌"
                            );
                            return;
                        }

                        if (!CryptographicOperations.FixedTimeEquals(providedToken, token))
                        {
                            await SendErrorAsync(
                                writer,
                                writeGate,
                                requestId,
                                ManagementProtocol.ErrorUnauthorized,
                                "管理令牌无效"
                            );
                            return;
                        }

                        initialized = true;
                        endpoints[clientId] = new ClientEndpoint { Writer = writer, Gate = writeGate };
                        var capabilities = new List<string>(ManagementProtocol.BaseCapabilities);
                        if (app.Agent != null)
                        {
                            capabilities.Add("agent");
                        }

                        await SendResultAsync(
                            writer,
                            writeGate,
                            requestId,
                            new
                            {
                                ok = true,
                                protocolVersion = ManagementProtocol.Version,
                                appVersion = app.AppVersion,
                                edition = app.Edition,
                                capabilities,
                            }
                        );
                        continue;
                    }

                    if (!initialized)
                    {
                        await SendErrorAsync(
                            writer,
                            writeGate,
                            requestId,
                            ManagementProtocol.ErrorNotInitialized,
                            "MCP 尚未初始化"
                        );
                        continue;
                    }

                    try
                    {
                        switch (method)
                        {
                            case "app.status":
                                await SendResultAsync(writer, writeGate, requestId, app.GetStatus());
                                break;
                            case "app.show":
                                app.Show();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "app.hide":
                                app.Hide();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "app.quit":
                                app.Quit();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "app.resetPosition":
                                app.ResetPosition();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "app.openInput":
                            {
                                var opened = app.OpenInput();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = opened });
                                break;
                            }
                            case "model.status":
                            case "model.verify":
                                await SendResultAsync(writer, writeGate, requestId, app.Models.GetStatus());
                                break;
                            case "model.sources":
                                await SendResultAsync(writer, writeGate, requestId, app.Models.Sources);
                                break;
                            case "model.install.start":
                            {
                                var sourceId = ReadRequiredString(request, "sourceId");
                                var job = app.Models.StartDownload(sourceId);
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    new { ok = true, jobId = job }
                                );
                                break;
                            }
                            case "model.install.cancel":
                            {
                                var discard = ReadBool(request, "discardPartial", false);
                                var cancelled = app.Models.Cancel(discard);
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    new { ok = true, cancelled }
                                );
                                break;
                            }
                            case "model.install.none":
                                app.Models.SetNone();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "model.install.import":
                            {
                                var path = ReadRequiredString(request, "path");
                                var allowUnverified = ReadBool(request, "allowUnverified", false);
                                var result = await app.Models.ImportAsync(path, allowUnverified);
                                if (result.RequiresConfirmation)
                                {
                                    await SendErrorDataAsync(
                                        writer,
                                        writeGate,
                                        requestId,
                                        ManagementProtocol.ErrorModelUnverified,
                                        "模型未经验证",
                                        new { hash = result.Hash, requiresConfirmation = true }
                                    );
                                }
                                else if (!result.Ok)
                                {
                                    await SendErrorAsync(
                                        writer,
                                        writeGate,
                                        requestId,
                                        400,
                                        result.Error ?? "模型导入失败"
                                    );
                                }
                                else
                                {
                                    await SendResultAsync(writer, writeGate, requestId, result);
                                }
                                break;
                            }
                            case "agent.status":
                                await SendResultAsync(writer, writeGate, requestId, RequireAgent().GetStatus());
                                break;
                            case "agent.harnesses":
                                await SendResultAsync(writer, writeGate, requestId, RequireAgent().GetHarnesses());
                                break;
                            case "agent.detect":
                                await SendResultAsync(writer, writeGate, requestId, RequireAgent().DetectHarnesses());
                                break;
                            case "agent.enable":
                            {
                                var enabled = ReadBool(request, "enabled", false);
                                var acceptPrivacy = ReadBool(request, "acceptPrivacy", false);
                                RequireAgent().SetEnabled(enabled, acceptPrivacy);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.selectHarness":
                            {
                                var harnessId = ReadRequiredString(request, "harnessId");
                                RequireAgent().SelectHarness(harnessId);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.connect":
                                await RequireAgent().ConnectAsync();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "agent.reconnect":
                                RequireAgent().Reconnect();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "agent.disconnect":
                                RequireAgent().Disconnect();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "agent.newConversation":
                                RequireAgent().NewConversation();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "agent.cancel":
                                RequireAgent().Cancel();
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            case "agent.puppetMode":
                            {
                                var enabled = ReadBool(request, "enabled", false);
                                var confirm = ReadBool(request, "confirm", false);
                                RequireAgent().SetPuppetMode(enabled, confirm);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.config.get":
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    RequireAgent().GetConfiguration()
                                );
                                break;
                            case "agent.config.set":
                            {
                                var optionId = ReadRequiredString(request, "optionId");
                                var value = ReadRequiredString(request, "value");
                                await RequireAgent().SetConfigurationAsync(optionId, value);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.workspace.get":
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    new { path = RequireAgent().GetWorkspacePath() }
                                );
                                break;
                            case "agent.workspace.create":
                            {
                                var parentPath = ReadRequiredString(request, "parentPath");
                                var name = ReadRequiredString(request, "name");
                                await RequireAgent().CreateWorkspaceAsync(parentPath, name);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.workspace.open":
                            {
                                var path = ReadRequiredString(request, "path");
                                await RequireAgent().OpenWorkspaceAsync(path);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.workspace.clear":
                            {
                                var path = ReadRequiredString(request, "path");
                                var confirm = ReadBool(request, "confirm", false);
                                await RequireAgent().ClearWorkspaceAsync(path, confirm);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.persona.get":
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    RequireAgent().GetPersona()
                                );
                                break;
                            case "agent.persona.set":
                            {
                                var text = ReadOptionalString(request, "text") ?? "";
                                RequireAgent().SetPersona(text);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            case "agent.permission.pending":
                                await SendResultAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    RequireAgent().GetPendingPermission()
                                );
                                break;
                            case "agent.permission.respond":
                            {
                                var permissionId = ReadRequiredString(request, "requestId");
                                var optionId = ReadOptionalString(request, "optionId");
                                RequireAgent().RespondPermission(permissionId, optionId);
                                await SendResultAsync(writer, writeGate, requestId, new { ok = true });
                                break;
                            }
                            default:
                                await SendErrorAsync(
                                    writer,
                                    writeGate,
                                    requestId,
                                    ManagementProtocol.ErrorMethodNotFound,
                                    "Method not found"
                                );
                                break;
                        }
                    }
                    catch (ArgumentException exception)
                    {
                        await SendErrorAsync(
                            writer,
                            writeGate,
                            requestId,
                            ManagementProtocol.ErrorInvalidRequest,
                            exception.Message
                        );
                    }
                    catch (InvalidOperationException exception)
                    {
                        await SendErrorAsync(writer, writeGate, requestId, 409, exception.Message);
                    }
                    catch (Exception exception)
                    {
                        await SendErrorAsync(writer, writeGate, requestId, -32603, exception.Message);
                    }
                }
            }
        }
        catch (OperationCanceledException)
        {
        }
        catch (IOException)
        {
        }
        finally
        {
            endpoints.TryRemove(clientId, out _);
        }
    }

    /// <summary>
    /// 向所有已握手的客户端推送一条 JSON-RPC 通知（无 id）。
    /// 通知只做尽力而为：写失败或连接已关闭的客户端会被移出广播列表。
    /// </summary>
    public void Broadcast(string method, object? payload = null)
    {
        if (endpoints.IsEmpty)
        {
            return;
        }

        string line;
        try
        {
            line = JsonSerializer.Serialize(
                new { jsonrpc = "2.0", method, @params = payload ?? new { } },
                WireJson
            );
        }
        catch (JsonException)
        {
            return;
        }

        _ = Task.Run(async () =>
        {
            foreach (var pair in endpoints.ToArray())
            {
                var endpoint = pair.Value;
                try
                {
                    await endpoint.Gate.WaitAsync(lifetime.Token);
                    try
                    {
                        await endpoint.Writer.WriteLineAsync(line);
                        await endpoint.Writer.FlushAsync();
                    }
                    finally
                    {
                        endpoint.Gate.Release();
                    }
                }
                catch
                {
                    endpoints.TryRemove(pair.Key, out _);
                }
            }
        });
    }

    private IAgentController RequireAgent() =>
        app.Agent ?? throw new InvalidOperationException("Agent 不可用");

    private static string ReadRequiredString(JsonElement request, string name)
    {
        if (
            !request.TryGetProperty("params", out var parameters)
            || parameters.ValueKind != JsonValueKind.Object
            || !parameters.TryGetProperty(name, out var value)
            || value.ValueKind != JsonValueKind.String
            || string.IsNullOrWhiteSpace(value.GetString())
        )
        {
            throw new ArgumentException($"缺少参数 {name}");
        }

        return value.GetString()!;
    }

    private static string? ReadOptionalString(JsonElement request, string name)
    {
        if (
            !request.TryGetProperty("params", out var parameters)
            || parameters.ValueKind != JsonValueKind.Object
            || !parameters.TryGetProperty(name, out var value)
            || value.ValueKind != JsonValueKind.String
        )
        {
            return null;
        }

        return value.GetString();
    }

    private static bool ReadBool(JsonElement request, string name, bool fallback)
    {
        if (
            !request.TryGetProperty("params", out var parameters)
            || parameters.ValueKind != JsonValueKind.Object
            || !parameters.TryGetProperty(name, out var value)
            || value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)
        )
        {
            return fallback;
        }

        return value.GetBoolean();
    }

    private static bool TryReadToken(JsonElement request, out byte[] provided)    {
        provided = [];
        if (
            !request.TryGetProperty("params", out var parameters)
            || parameters.ValueKind != JsonValueKind.Object
            || !parameters.TryGetProperty("token", out var tokenValue)
            || tokenValue.ValueKind != JsonValueKind.String
        )
        {
            return false;
        }

        var text = tokenValue.GetString();
        if (string.IsNullOrEmpty(text))
        {
            return false;
        }

        provided = Encoding.UTF8.GetBytes(text);
        return true;
    }

    private static async Task<string?> ReadLineAsync(StreamReader reader, CancellationToken token)
    {
        var builder = new StringBuilder(256);
        var single = new char[1];

        while (true)
        {
            var read = await reader.ReadAsync(single.AsMemory(0, 1), token);
            if (read == 0)
            {
                return builder.Length == 0 ? null : builder.ToString();
            }

            var ch = single[0];
            if (ch == '\n')
            {
                return builder.ToString();
            }

            if (builder.Length >= ManagementProtocol.MaxLineBytes)
            {
                throw new IOException("管理请求过大。");
            }

            builder.Append(ch);
        }
    }

    private static Task SendResultAsync(
        StreamWriter writer,
        SemaphoreSlim gate,
        JsonElement? id,
        object? result
    ) => SendAsync(writer, gate, new { jsonrpc = "2.0", id, result });

    private static Task SendErrorAsync(
        StreamWriter writer,
        SemaphoreSlim gate,
        JsonElement? id,
        int code,
        string message
    ) => SendAsync(writer, gate, new { jsonrpc = "2.0", id, error = new { code, message } });

    private static Task SendErrorDataAsync(
        StreamWriter writer,
        SemaphoreSlim gate,
        JsonElement? id,
        int code,
        string message,
        object data
    ) =>
        SendAsync(
            writer,
            gate,
            new { jsonrpc = "2.0", id, error = new { code, message, data } }
        );

    private static async Task SendAsync(StreamWriter writer, SemaphoreSlim gate, object payload)
    {
        var json = JsonSerializer.Serialize(payload, WireJson);
        await gate.WaitAsync();
        try
        {
            await writer.WriteLineAsync(json);
            await writer.FlushAsync();
        }
        finally
        {
            gate.Release();
        }
    }

    public void Dispose()
    {
        if (lifetime.IsCancellationRequested)
        {
            return;
        }

        lifetime.Cancel();
        foreach (var client in clients.Values)
        {
            try
            {
                client.Wait(TimeSpan.FromMilliseconds(200));
            }
            catch
            {
                // 忽略关闭阶段的异常
            }
        }
        lifetime.Dispose();
    }
}
