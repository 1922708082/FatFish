namespace BigBlueFish.Management;

/// <summary>从启动参数里解析管理管道配置并启动服务。</summary>
public static class ManagementHost
{
    public static ManagementServer? StartFromArgs(string[] args, IManagementApp app)
    {
        var pipe = ReadArgument(args, "--management-pipe");
        var token = ReadArgument(args, "--management-token");
        if (string.IsNullOrWhiteSpace(pipe) || string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        var server = new ManagementServer(pipe, token, app);
        server.Start();
        return server;
    }

    private static string? ReadArgument(string[] args, string name)
    {
        for (var index = 0; index < args.Length; index++)
        {
            var value = args[index];
            if (value.StartsWith(name + "=", StringComparison.Ordinal))
            {
                return value[(name.Length + 1)..];
            }

            if (value == name && index + 1 < args.Length)
            {
                return args[index + 1];
            }
        }

        return null;
    }
}
