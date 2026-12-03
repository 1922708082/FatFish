using System.Security.Cryptography;
using System.Text.Json;

namespace BigBlueFish.Management;

public sealed record ModelSourceInfo(
    string Id,
    string Label,
    string FileName,
    string Url,
    string Page,
    string Sha256,
    long KnownSizeBytes
);

public sealed record ModelSelectionInfo(string Source, string? FileName, string? Sha256);

public sealed record ModelPartialInfo(string SourceId, long Received, long Total, double Percent);

public sealed record ModelStatus(
    string State,
    ModelSelectionInfo? Selection,
    bool Available,
    IReadOnlyList<ModelSourceInfo> Sources,
    ModelPartialInfo? Partial,
    string? Error,
    string? JobId
);

public sealed record ModelImportResult(bool Ok, bool RequiresConfirmation, string? Hash, string? Error);

/// <summary>
/// 与上游 ModelStore / ArtifactDownload 兼容的无界面模型安装服务。
/// 文件布局：data/models/*.gguf、data/model-selection.json。
/// </summary>
public sealed class ModelInstallService
{
    private static readonly JsonSerializerOptions SelectionJson = new();

    private readonly object gate = new();
    private readonly string dataDirectory;
    private CancellationTokenSource? active;
    private string jobId = "";
    private string state = "idle";
    private string? error;
    private string activeSourceId = "";
    private long received;
    private long total;
    private DateTime lastProgressAt = DateTime.MinValue;
    private bool discardOnCancel;

    public ModelInstallService(string dataDirectory)
    {
        this.dataDirectory = Path.GetFullPath(dataDirectory);
        Directory.CreateDirectory(ModelsDirectory);
    }

    /// <summary>模型选择或状态变化时触发；上游可用来刷新 brain 可用性。</summary>
    public Action? Changed { get; set; }

    public string ModelsDirectory => Path.Combine(dataDirectory, "models");

    public IReadOnlyList<ModelSourceInfo> Sources { get; } =
    [
        new(
            "huggingface",
            "Hugging Face（推荐）",
            "Qwen3.5-4B-heretic-Q4_K_M.gguf",
            "https://huggingface.co/Biomanticus/Qwen3.5-4B-heretic-gguf/resolve/b63ff4662e4863cfa005c9cd8ed34b87ed44b7e1/Qwen3.5-4B-heretic-f16_Q4_K_M.gguf?download=true",
            "https://huggingface.co/Biomanticus/Qwen3.5-4B-heretic-gguf/tree/b63ff4662e4863cfa005c9cd8ed34b87ed44b7e1",
            "8485535a36c9f333574d08b650ad698ac02ec30752bd9cd87e493a3b7531bee1",
            2708804480
        ),
        new(
            "modelscope",
            "国内源（稳定）",
            "qwen3-5-4B-Q4_K_M.gguf",
            "https://modelscope.cn/models/diodel/Qwen3.5-4B-Q4_K_M-GGUF/resolve/124e4a76470ea89369ecddc493a8c1d75e3c9498/qwen3-5-4B-Q4_K_M.gguf",
            "https://modelscope.cn/models/diodel/Qwen3.5-4B-Q4_K_M-GGUF/files",
            "de8e96cd0d0c358487091aaaed1346bc02e61da3d4b412c833662702e233e78c",
            0
        ),
    ];

    public ModelStatus GetStatus()
    {
        lock (gate)
        {
            var selection = ReadSelection();
            var available = ResolveModelPath() is not null;
            var partial = state == "downloading"
                ? new ModelPartialInfo(activeSourceId, received, total, Percent(received, total))
                : FindPartial();

            return new ModelStatus(
                state,
                selection,
                available,
                Sources,
                partial,
                error,
                string.IsNullOrEmpty(jobId) ? null : jobId
            );
        }
    }

    public string StartDownload(string sourceId)
    {
        var source = Sources.FirstOrDefault(item => item.Id == sourceId)
            ?? throw new ArgumentException("未知的模型源。", nameof(sourceId));

        lock (gate)
        {
            if (active is not null)
            {
                throw new InvalidOperationException("已有模型任务在进行。");
            }

            jobId = $"m-{Guid.NewGuid():N}"[..10];
            state = "downloading";
            error = null;
            activeSourceId = source.Id;
            received = 0;
            total = source.KnownSizeBytes;
            discardOnCancel = false;
            lastProgressAt = DateTime.MinValue;

            var cancellation = new CancellationTokenSource();
            active = cancellation;
            _ = Task.Run(() => DownloadAsync(source, cancellation.Token));
            RaiseChanged();
            return jobId;
        }
    }

    public bool Cancel(bool discardPartial)
    {
        lock (gate)
        {
            if (active is null)
            {
                return false;
            }

            discardOnCancel = discardPartial;
            active.Cancel();
            return true;
        }
    }

    public async Task<ModelImportResult> ImportAsync(
        string path,
        bool allowUnverified,
        CancellationToken token = default
    )
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return new ModelImportResult(false, false, null, "模型路径不能为空。");
        }

        lock (gate)
        {
            if (active is not null)
            {
                return new ModelImportResult(false, false, null, "请先停止当前模型任务。");
            }
        }

        if (!File.Exists(path))
        {
            return new ModelImportResult(false, false, null, "模型文件不存在。");
        }
        if (!IsGguf(path))
        {
            return new ModelImportResult(false, false, null, "请选择有效的 GGUF 模型文件。");
        }

        var hash = await HashAsync(path, token);
        var known = Sources.FirstOrDefault(item =>
            item.Sha256.Equals(hash, StringComparison.OrdinalIgnoreCase)
        );

        if (known is null && !allowUnverified)
        {
            return new ModelImportResult(false, true, hash, null);
        }

        var folder = ModelsDirectory;
        Directory.CreateDirectory(folder);
        var name = Path.GetFileName(path);
        var destination = Path.Combine(folder, name);
        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;

        if (!Path.GetFullPath(path).Equals(Path.GetFullPath(destination), comparison))
        {
            var partial = destination + ".importing";
            await using (var source = File.OpenRead(path))
            await using (var output = File.Create(partial))
            {
                await source.CopyToAsync(output, token);
            }

            if (!IsGguf(partial) || await HashAsync(partial, token) != hash)
            {
                File.Delete(partial);
                return new ModelImportResult(false, false, null, "模型文件复制未完成，请重试。");
            }

            File.Move(partial, destination, true);
        }

        WriteSelection(new ModelSelectionInfo(known?.Id ?? "manual", name, hash));
        lock (gate)
        {
            state = "ready";
            error = null;
        }
        RaiseChanged();
        return new ModelImportResult(true, false, hash, null);
    }

    public void SetNone()
    {
        lock (gate)
        {
            if (active is not null)
            {
                throw new InvalidOperationException("请先停止当前模型任务。");
            }
        }

        WriteSelection(new ModelSelectionInfo("none", null, null));
        lock (gate)
        {
            state = "idle";
            error = null;
        }
        RaiseChanged();
    }

    public string? ResolveModelPath()
    {
        var selection = ReadSelection();
        if (selection?.Source == "none")
        {
            return null;
        }

        if (selection?.FileName is { } selected)
        {
            if (Path.GetFileName(selected) != selected)
            {
                return null;
            }
            var path = Path.Combine(ModelsDirectory, selected);
            return IsGguf(path) ? path : null;
        }

        foreach (var name in new[]
        {
            Sources[0].FileName,
            "Qwen3.5-4B-heretic-f16_Q4_K_M.gguf",
            Sources[1].FileName,
        })
        {
            var path = Path.Combine(ModelsDirectory, name);
            if (IsGguf(path))
            {
                return path;
            }
        }

        return null;
    }

    private async Task DownloadAsync(ModelSourceInfo source, CancellationToken token)
    {
        var destination = Path.Combine(ModelsDirectory, source.FileName);
        var partial = destination + ".partial";

        try
        {
            if (File.Exists(destination) && await HashAsync(destination, token) == source.Sha256)
            {
                Complete(source, destination);
                return;
            }

            using var client = new HttpClient(
                new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(20) }
            )
            {
                Timeout = TimeSpan.FromHours(2),
            };

            var offset = File.Exists(partial) ? new FileInfo(partial).Length : 0;
            using var request = new HttpRequestMessage(HttpMethod.Get, source.Url);
            request.Headers.UserAgent.ParseAdd("BigBlueFish-Management/1");
            if (offset > 0)
            {
                request.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(offset, null);
            }

            using var response = await client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                token
            );

            if (response.StatusCode == System.Net.HttpStatusCode.RequestedRangeNotSatisfiable)
            {
                if (await HashAsync(partial, token) == source.Sha256)
                {
                    File.Move(partial, destination, true);
                    Complete(source, destination);
                    return;
                }

                File.Delete(partial);
                throw new IOException("未完成的下载需要重新开始，请重试。");
            }

            response.EnsureSuccessStatusCode();
            var append =
                offset > 0
                && response.StatusCode == System.Net.HttpStatusCode.PartialContent
                && response.Content.Headers.ContentRange?.From == offset;
            if (!append)
            {
                offset = 0;
            }

            var contentLength = response.Content.Headers.ContentLength ?? 0;
            var contentRangeLength = response.Content.Headers.ContentRange?.Length ?? 0;
            var totalBytes = contentRangeLength > 0 ? contentRangeLength : contentLength + offset;

            lock (gate)
            {
                total = totalBytes;
                received = offset;
            }

            await using (var input = await response.Content.ReadAsStreamAsync(token))
            await using (var output = new FileStream(
                partial,
                append ? FileMode.Append : FileMode.Create,
                FileAccess.Write,
                FileShare.Read,
                1024 * 1024,
                true
            ))
            {
                var buffer = new byte[1024 * 1024];
                var current = offset;

                while (true)
                {
                    using var idle = CancellationTokenSource.CreateLinkedTokenSource(token);
                    idle.CancelAfter(TimeSpan.FromSeconds(45));

                    int read;
                    try
                    {
                        read = await input.ReadAsync(buffer, idle.Token);
                    }
                    catch (OperationCanceledException) when (!token.IsCancellationRequested)
                    {
                        throw new IOException("下载连接暂时没有响应。");
                    }

                    if (read == 0)
                    {
                        break;
                    }

                    await output.WriteAsync(buffer.AsMemory(0, read), token);
                    current += read;
                    ReportProgress(current, totalBytes);
                }
            }

            if (totalBytes > 0 && new FileInfo(partial).Length < totalBytes)
            {
                throw new IOException("下载连接提前结束，已有进度已保留，请重试。");
            }

            lock (gate)
            {
                state = "verifying";
                error = null;
            }
            RaiseChanged();

            var hash = await HashAsync(partial, token);
            if (!hash.Equals(source.Sha256, StringComparison.OrdinalIgnoreCase))
            {
                File.Delete(partial);
                throw new InvalidDataException("下载文件校验未通过，请重试。");
            }

            File.Move(partial, destination, true);
            Complete(source, destination);
        }
        catch (OperationCanceledException)
        {
            lock (gate)
            {
                state = "idle";
                error = null;
                jobId = "";
                var discard = discardOnCancel;
                discardOnCancel = false;
                if (discard)
                {
                    try
                    {
                        File.Delete(partial);
                    }
                    catch
                    {
                        // 清理失败不影响取消结果
                    }
                }
            }
            RaiseChanged();
        }
        catch (Exception exception)
        {
            lock (gate)
            {
                state = "failed";
                error = exception.Message;
                jobId = "";
            }
            RaiseChanged();
        }
        finally
        {
            lock (gate)
            {
                active?.Dispose();
                active = null;
            }
        }
    }

    private void Complete(ModelSourceInfo source, string destination)
    {
        WriteSelection(new ModelSelectionInfo(source.Id, Path.GetFileName(destination), source.Sha256));
        lock (gate)
        {
            state = "ready";
            error = null;
            jobId = "";
            received = new FileInfo(destination).Length;
            total = received;
        }
        RaiseChanged();
    }

    private void ReportProgress(long current, long totalBytes)
    {
        lock (gate)
        {
            received = current;
            total = totalBytes;
        }

        if (DateTime.UtcNow - lastProgressAt < TimeSpan.FromMilliseconds(700))
        {
            return;
        }

        lastProgressAt = DateTime.UtcNow;
        RaiseChanged();
    }

    private ModelPartialInfo? FindPartial()
    {
        foreach (var source in Sources)
        {
            var partial = Path.Combine(ModelsDirectory, source.FileName) + ".partial";
            if (!File.Exists(partial))
            {
                continue;
            }

            var size = new FileInfo(partial).Length;
            return new ModelPartialInfo(
                source.Id,
                size,
                source.KnownSizeBytes,
                Percent(size, source.KnownSizeBytes)
            );
        }

        return null;
    }

    private ModelSelectionInfo? ReadSelection()
    {
        try
        {
            var path = Path.Combine(dataDirectory, "model-selection.json");
            return JsonSerializer.Deserialize<ModelSelectionInfo>(
                File.ReadAllText(path),
                SelectionJson
            );
        }
        catch
        {
            return null;
        }
    }

    private void WriteSelection(ModelSelectionInfo selection)
    {
        var path = Path.Combine(dataDirectory, "model-selection.json");
        var temporary = path + ".tmp";
        File.WriteAllText(temporary, JsonSerializer.Serialize(selection, SelectionJson));
        File.Move(temporary, path, true);
    }

    private static bool IsGguf(string path)
    {
        try
        {
            using var input = File.OpenRead(path);
            if (input.Length < 24)
            {
                return false;
            }

            using var reader = new BinaryReader(input);
            return reader.ReadUInt32() == 0x46554747
                && reader.ReadUInt32() > 0
                && reader.ReadUInt64() > 0
                && reader.ReadUInt64() > 0;
        }
        catch
        {
            return false;
        }
    }

    private static async Task<string> HashAsync(string path, CancellationToken token)
    {
        await using var input = File.OpenRead(path);
        return Convert.ToHexString(await SHA256.HashDataAsync(input, token)).ToLowerInvariant();
    }

    private static double Percent(long current, long totalBytes) =>
        totalBytes > 0 ? Math.Clamp(100d * current / totalBytes, 0, 100) : 0;

    private void RaiseChanged() => Changed?.Invoke();
}
