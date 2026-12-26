// SPDX-License-Identifier: GPL-3.0-or-later
using System.Text.Json;
using System.Text.Encodings.Web;
using System.Threading.Channels;

namespace Shelfworn.Media;

internal static class Program
{
    public static async Task<int> Main(string[] args)
    {
        if (args.Length != 0 || !Console.IsInputRedirected || !Console.IsOutputRedirected) return 2;
        // The production entry point has no fixture switch.
        return await Protocol.Run(Console.OpenStandardInput(), Console.OpenStandardOutput(), WindowsSessions.Open);
    }
}

internal static class Protocol
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        // Private stdio JSON is never embedded in HTML.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    private const int MaxCommandBytes = 256;
    private const int MaxReplyBytes = 600 * 1024;

    public static async Task<int> Run(Stream input, Stream output, Func<CancellationToken, Task<ISessions>> open)
    {
        using var life = new CancellationTokenSource();
        using var outputLock = new SemaphoreSlim(1, 1);
        var commands = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(16) { SingleReader = true, SingleWriter = true });
        var changes = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
        var reader = Task.Run(ReadCommands);
        Monitor? monitor = null;
        Task? commandsTask = null;
        Task? changesTask = null;

        async Task Send(object message)
        {
            var bytes = JsonSerializer.SerializeToUtf8Bytes(message, Json);
            if (bytes.Length > MaxReplyBytes) throw new InvalidDataException();
            await outputLock.WaitAsync(life.Token);
            try
            {
                await output.WriteAsync(bytes, life.Token);
                await output.WriteAsync("\n"u8.ToArray(), life.Token);
                await output.FlushAsync(life.Token);
            }
            finally { outputLock.Release(); }
        }

        async Task ReadCommands()
        {
            byte[] buffer = new byte[512];
            byte[] line = new byte[MaxCommandBytes];
            int length = 0;
            try
            {
                while (!life.IsCancellationRequested)
                {
                    int count = await input.ReadAsync(buffer, life.Token);
                    if (count == 0) break;
                    for (int index = 0; index < count; index++)
                    {
                        byte value = buffer[index];
                        if (value == '\n')
                        {
                            if (length == 0 || !commands.Writer.TryWrite(line[..length])) return;
                            length = 0;
                        }
                        else
                        {
                            if (length == line.Length) return;
                            line[length++] = value;
                        }
                    }
                }
            }
            catch (IOException) { }
            catch (OperationCanceledException) { }
            finally
            {
                commands.Writer.TryComplete();
                try { life.Cancel(); }
                catch (ObjectDisposedException) { }
            }
        }

        async Task ServeCommands(Monitor active)
        {
            await foreach (var bytes in commands.Reader.ReadAllAsync(life.Token))
            {
                using var document = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 3 });
                var root = document.RootElement;
                int id = root.GetProperty("id").GetInt32();
                string? method = root.GetProperty("method").GetString();
                if (id <= 0 || root.EnumerateObject().Count() != (method == "control" ? 6 : 3))
                    throw new InvalidDataException();
                switch (method)
                {
                    case "select":
                        string? sourceId = root.GetProperty("sourceId").GetString();
                        if (sourceId is not null && (sourceId.Length != 33 || sourceId[0] != 's' ||
                            !Guid.TryParseExact(sourceId[1..], "N", out _))) throw new InvalidDataException();
                        var selected = active.Select(sourceId);
                        if (selected is null) await Send(new { id, error = "unknown_source", state = active.Snapshot() });
                        else await Send(new { id, state = selected });
                        break;
                    case "artwork":
                        string? revision = root.GetProperty("revision").GetString();
                        if (revision is null || revision.Length is 0 or > 19 ||
                            !revision.All(char.IsAsciiDigit)) throw new InvalidDataException();
                        await Send(new { id, revision, art = active.Artwork(revision) });
                        break;
                    case "control":
                        var targetId = root.GetProperty("sourceId").GetString();
                        var selection = root.GetProperty("selection").GetString();
                        var action = root.GetProperty("action").GetString() switch
                        {
                            "play" => ControlAction.Play,
                            "pause" => ControlAction.Pause,
                            "previous" => ControlAction.Previous,
                            "next" => ControlAction.Next,
                            "seek" => ControlAction.Seek,
                            _ => throw new InvalidDataException()
                        };
                        var position = root.GetProperty("positionMs");
                        if (targetId is null || targetId.Length != 33 || targetId[0] != 's' ||
                            !Guid.TryParseExact(targetId[1..], "N", out _) || selection is null ||
                            !Guid.TryParseExact(selection, "N", out _) ||
                            (action == ControlAction.Seek ? position.ValueKind != JsonValueKind.Number : position.ValueKind != JsonValueKind.Null))
                            throw new InvalidDataException();
                        long? requested = action == ControlAction.Seek ? position.GetInt64() : null;
                        string result = await active.Control(targetId, selection, action, requested, life.Token);
                        await Send(new { id, result });
                        break;
                    default:
                        throw new InvalidDataException();
                }
            }
        }

        async Task PublishChanges(Monitor active)
        {
            await foreach (var _ in changes.Reader.ReadAllAsync(life.Token))
                await Send(new { state = active.Snapshot() });
        }

        void Notify() => changes.Writer.TryWrite(true);

        try
        {
            using var startup = CancellationTokenSource.CreateLinkedTokenSource(life.Token);
            startup.CancelAfter(TimeSpan.FromSeconds(5));
            ISessions provider;
            try { provider = await open(startup.Token); }
            catch (Exception error) when (!life.IsCancellationRequested)
            {
                string status = error is UnauthorizedAccessException || error.HResult == unchecked((int)0x80070005)
                    ? "denied" : "unavailable";
                await Send(new { state = new State("1", status, null, false, [], "", "", "", null, null, null, null, false) });
                await reader;
                return 0;
            }
            monitor = new Monitor(provider);
            monitor.Changed += Notify;
            Notify();
            commandsTask = ServeCommands(monitor);
            changesTask = PublishChanges(monitor);
            var completed = await Task.WhenAny(reader, commandsTask, changesTask);
            await completed;
            return 0;
        }
        catch (OperationCanceledException) when (life.IsCancellationRequested) { return 0; }
        catch (IOException) { return 0; }
        catch (Exception) { return 2; }
        finally
        {
            life.Cancel();
            if (monitor is not null)
            {
                monitor.Changed -= Notify;
                monitor.Dispose();
            }
            // Observe both writers before disposing their shared lock.
            foreach (var task in new[] { commandsTask, changesTask })
            {
                try { if (task is not null) await task; }
                catch (Exception) { }
            }
        }
    }
}
