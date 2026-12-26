// SPDX-License-Identifier: GPL-3.0-or-later
using System.Diagnostics;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;

namespace Shelfworn.Media;

internal static class Fixtures
{
    internal const string Png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC";

    private sealed class FakeSession(string label, Kind kind, Playback playback, string title) : ISession
    {
        public string Label => label;
        public Playback Playback { get; set; } = playback;
        public string Title { get; set; } = title;
        public double Position { get; set; } = 1200;
        public Capabilities Capabilities { get; set; }
        public SeekWindow? SeekWindow { get; set; }
        public List<(ControlAction Action, long? Ticks)> Commands { get; } = [];
        public Func<CancellationToken, Task<bool>> CommandResult { get; set; } = _ => Task.FromResult(true);
        public Func<CancellationToken, Task<Art?>> ArtReader { get; set; } = _ => Task.FromResult<Art?>(null);
        public event Action<SessionChange>? Changed;
        public int Listeners => Changed?.GetInvocationList().Length ?? 0;
        public void Fire(bool media = false) => Changed?.Invoke(media ? SessionChange.Media : SessionChange.Playback);
        public void Seek(double position)
        {
            Position = position;
            Changed?.Invoke(SessionChange.Timeline);
        }
        public Reading ReadPlayback() => new(kind, Playback, 1, Capabilities);
        public Timing? ReadTimeline(Reading reading) => new(Position, 10_000, reading.Playback == Playback.Playing ? 1 : 0, SeekWindow);
        public Task<Track?> ReadTrack(CancellationToken token) => Task.FromResult<Track?>(new(Title, "Synthetic Artist", "", ArtReader));
        public Task<bool> RunControl(ControlAction action, long? ticks, CancellationToken token)
        {
            Commands.Add((action, ticks));
            return CommandResult(token);
        }
        public void Dispose() => Changed = null;
    }

    private sealed class FakeSessions(params FakeSession[] initial) : ISessions
    {
        public IReadOnlyList<ISession> List { get; set; } = initial;
        public ISession? Current { get; set; }
        public bool Denied { get; set; }
        public bool IsDisposed { get; private set; }
        public event Action? Changed;
        public int Listeners => Changed?.GetInvocationList().Length ?? 0;
        public void Fire() => Changed?.Invoke();
        public (IReadOnlyList<ISession>, ISession?) Read() => Denied ? throw new UnauthorizedAccessException() : (List, Current);
        public void Dispose() => IsDisposed = true;
    }

    public static async Task<int> Main(string[] args)
    {
        if (args is ["jpeg"])
        {
            Console.WriteLine(Convert.ToBase64String(await MakeJpeg()));
            return 0;
        }
        if (args is ["pipe"] or ["denied"] or ["unavailable"])
        {
            return await Protocol.Run(Console.OpenStandardInput(), Console.OpenStandardOutput(), _ =>
            {
                if (args[0] == "denied") throw new UnauthorizedAccessException();
                if (args[0] == "unavailable") throw new InvalidOperationException();
                var player = new FakeSession("Mock player", Kind.Music, Playback.Playing, "Synthetic Track")
                {
                    ArtReader = token => Raster.Validate(Convert.FromBase64String(Png), token),
                    Capabilities = new(true, true, true, false, true),
                    SeekWindow = new(20_000_000, 500, 9500),
                    CommandResult = _ => Task.FromResult(false)
                };
                return Task.FromResult<ISessions>(new FakeSessions(player));
            });
        }
        if (args.Length != 0) return 2;
        SelectionAndDisposal();
        await SelectedControls();
        await ArtworkRace();
        await ArtworkDeadline();
        Timeline();
        await RasterChecks();
        return 0;
    }

    private static async Task SelectedControls()
    {
        using var first = new FakeSession("First", Kind.Music, Playback.Paused, "One")
        {
            Capabilities = new(true, true, true, true, true),
            SeekWindow = new(20_000_000, 500, 9500)
        };
        using var second = new FakeSession("Second", Kind.Music, Playback.Paused, "Two");
        var provider = new FakeSessions(first, second) { Current = first };
        using var monitor = new Monitor(provider);
        var view = monitor.Snapshot();
        string source = view.SourceId!;
        string target = view.Controls!.Selection;
        Task<string> Run(ControlAction action, long? position = null) => monitor.Control(source, target, action, position, default);
        Check(view.Controls is { Play: true, Pause: false, Seek: { MinMs: 500, MaxMs: 9500 } }, "advertised capabilities");
        Check(first.Commands.Count == 0 && second.Commands.Count == 0, "opening and Auto never command");
        Check(await monitor.Control(view.Sources.Single(value => value.Id != source).Id, target, ControlAction.Next, null, default) == "stale", "wrong session");
        Check(await Run(ControlAction.Pause) == "unsupported", "pause while paused");
        Check(await Run(ControlAction.Seek, 499) == "invalid" && await Run(ControlAction.Seek, 9501) == "invalid", "seek out of bounds");
        Check(await Run(ControlAction.Seek, 500) == "accepted" && await Run(ControlAction.Seek, 9500) == "accepted", "seek endpoints");
        Check(first.Commands.SequenceEqual(new[] { (ControlAction.Seek, (long?)25_000_000), (ControlAction.Seek, (long?)115_000_000) }), "seek relative time converted to native ticks");
        first.SeekWindow = null;
        Check(await Run(ControlAction.Seek, 1000) == "unsupported", "missing timeline before command");
        var pending = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        first.CommandResult = _ => pending.Task;
        var play = Run(ControlAction.Play);
        Check(await Run(ControlAction.Previous) == "busy", "pending fence");
        Check(monitor.Snapshot().Status == "paused", "no optimistic state");
        pending.SetResult(false);
        Check(await play == "rejected", "negative acknowledgement");
        Check(monitor.Snapshot().Status == "paused", "rejection preserves state");
        first.CommandResult = _ => Task.FromResult(true);
        Check(await Run(ControlAction.Play) == "accepted" && await Run(ControlAction.Previous) == "accepted" &&
            await Run(ControlAction.Next) == "accepted", "exact discrete operations");
        first.Playback = Playback.Playing;
        first.Fire();
        Check(await Run(ControlAction.Pause) == "accepted", "pause on observed transition");
        first.Fire(media: true);
        Check(await Run(ControlAction.Next) == "stale", "old media selection identity");
        target = monitor.Snapshot().Controls!.Selection;
        provider.List = [second];
        provider.Current = second;
        Check(await Run(ControlAction.Next) == "stale" && second.Commands.Count == 0, "vanished session without notification and no fallback");
        Console.WriteLine("PASS native selected commands, capability and timeline recheck, bounded seek, stale and vanished targets, pending fence and rejection");
    }

    private static void SelectionAndDisposal()
    {
        for (int cycle = 0; cycle < 10; cycle++)
        {
            using var first = new FakeSession("Same player", Kind.Music, Playback.Playing, "First");
            using var second = new FakeSession("Same player", Kind.Music, Playback.Playing, "Second");
            using var unknown = new FakeSession("Unknown", Kind.Unknown, Playback.Playing, "Unknown");
            using var video = new FakeSession("Video", Kind.Video, Playback.Playing, "Video");
            var provider = new FakeSessions(first, second, unknown, video) { Current = second };
            using (var monitor = new Monitor(provider))
            {
                var initial = monitor.Snapshot();
                Check(initial.Title == "Second" && initial.Sources.Length == 3, "Windows current and video exclusion");
                Check(initial.Sources.Count(source => source.Label == "Same player") == 2 &&
                    initial.Sources.Select(source => source.Id).Distinct().Count() == 3, "distinct session ids");
                provider.Current = first;
                provider.Fire();
                Check(monitor.Snapshot().SourceId == initial.SourceId, "stable tie");
                var firstId = initial.Sources.First(source => source.Label == "Same player" && source.Id != initial.SourceId).Id;
                Check(monitor.Select(firstId) is { Manual: true, Title: "First" }, "manual select");
                Check(monitor.Select("s99") is null, "unknown source rejected");
                Check(monitor.Select(null) is { Manual: false, Title: "First" }, "clear manual select");

                first.Playback = Playback.Paused;
                first.Fire();
                Check(monitor.Snapshot().Title == "Second", "playing music over paused music");
                second.Playback = Playback.Paused;
                second.Fire();
                Check(monitor.Snapshot() is { Title: "Second", Status: "paused" }, "retain confirmed paused music over unclassified playback");
                var unknownId = monitor.Snapshot().Sources.Single(source => source.Label == "Unknown").Id;
                Check(monitor.Select(unknownId) is { Manual: true, Title: "Unknown" }, "manual unclassified playback");
                Check(monitor.Select(null) is { Manual: false, Title: "First", Status: "paused" }, "Auto returns to confirmed paused music");
                unknown.Playback = Playback.Other;
                unknown.Fire();
                Check(monitor.Snapshot() is { Status: "paused", Title: "First", Rate: 0 }, "paused fallback");
                first.Playback = Playback.Playing;
                first.Fire();
                Check(monitor.Snapshot() is { Status: "playing", Title: "First", Rate: 1 }, "resume");
                // A source can disappear before the session-list event reaches the reader.
                provider.List = [second, video];
                Check(monitor.Select(firstId) is null, "selection rejects disappeared source after refreshing");
                Check(first.Listeners == 0 && unknown.Listeners == 0 && monitor.Snapshot().Title == "Second", "session removal");
                provider.Denied = true;
                provider.Fire();
                Check(monitor.Snapshot() is { Status: "denied", HasArt: false, Title: "", SourceId: null }, "denied clears");
                provider.Denied = false;
                provider.List = [video];
                provider.Fire();
                Check(monitor.Snapshot() is { Status: "idle", HasArt: false, SourceId: null }, "idle clears");
            }
            Check(provider.IsDisposed && provider.Listeners + first.Listeners + second.Listeners + unknown.Listeners + video.Listeners == 0,
                "all listeners removed");
        }
        Console.WriteLine("PASS native Auto paused-music retention, confirmed-playing switch, manual unclassified selection, disappearing source and ten listener teardown cycles");
    }

    private static async Task ArtworkRace()
    {
        var old = new TaskCompletionSource<Art?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var fresh = new TaskCompletionSource<Art?>(TaskCreationOptions.RunContinuationsAsynchronously);
        var obsolete = new Art("image/png", [1]);
        var replacement = new Art("image/png", [2]);
        using var player = new FakeSession("Player", Kind.Music, Playback.Playing, "Old") { ArtReader = _ => old.Task };
        using var monitor = new Monitor(new FakeSessions(player));
        var before = monitor.Snapshot().ArtRevision;
        player.Title = "Current";
        player.ArtReader = _ => fresh.Task;
        player.Fire(true);
        Check(monitor.Snapshot() is { Title: "Current", HasArt: false }, "invalidate on media change");
        fresh.SetResult(replacement);
        await Until(() => monitor.Snapshot().HasArt);
        var revision = monitor.Snapshot().ArtRevision!;
        old.SetResult(obsolete);
        Check(before is null && ReferenceEquals(monitor.Artwork(revision), replacement), "reject stale artwork");
        player.Playback = Playback.Paused;
        player.Fire();
        Check(monitor.Snapshot().ArtRevision == revision, "pause preserves art identity");
        player.Playback = Playback.Playing;
        player.Fire();
        Check(monitor.Snapshot().ArtRevision == revision, "resume preserves art identity");
        player.Seek(2400);
        Check(monitor.Snapshot() is { PositionMs: 2400 } && monitor.Snapshot().ArtRevision == revision, "seek preserves art identity");
        player.ArtReader = _ => Task.FromResult<Art?>(new("image/png", [2]));
        player.Fire(true);
        Check(monitor.Snapshot().ArtRevision == revision, "duplicate media notification preserves identical artwork");
        var edited = new TaskCompletionSource<Art?>(TaskCreationOptions.RunContinuationsAsynchronously);
        player.ArtReader = _ => edited.Task;
        player.Fire(true);
        Check(monitor.Snapshot().ArtRevision == revision, "same track retains artwork while reading thumbnail");
        edited.SetResult(obsolete);
        await Until(() => monitor.Snapshot().ArtRevision != revision);
        Check(monitor.Artwork(revision) is null && monitor.Snapshot().Title == "Current", "same-track artwork replaces token");
        revision = monitor.Snapshot().ArtRevision!;
        // Switch again while a previous revision actually has art.
        player.ArtReader = _ => Task.FromResult<Art?>(null);
        player.Title = "";
        player.Fire(true);
        Check(monitor.Artwork(revision) is null && monitor.Snapshot() is { HasArt: false, Title: "" }, "clear previously visible art");
        Console.WriteLine("PASS native pause/resume, duplicate media events, same-track replacement and delayed-art supersession");
    }

    private static async Task ArtworkDeadline()
    {
        var placeholder = new Art("image/png", [1]);
        var late = new TaskCompletionSource<Art?>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var player = new FakeSession("Player", Kind.Music, Playback.Playing, "Track")
        {
            ArtReader = _ => Task.FromResult<Art?>(placeholder)
        };
        using var monitor = new Monitor(new FakeSessions(player));
        var token = monitor.Snapshot().ArtRevision!;
        player.ArtReader = _ => late.Task;
        player.Fire(true);
        Check(ReferenceEquals(monitor.Artwork(token), placeholder), "pending thumbnail keeps prior cover for the same track");
        await Until(() => monitor.Snapshot().ArtRevision is null, timeoutMs: 6500);
        late.SetResult(new Art("image/png", [2]));
        Check(monitor.Artwork(token) is null && !monitor.Snapshot().HasArt, "deadline clears cover and rejects late output");
        Console.WriteLine("PASS native thumbnail deadline clears art and fences a supplier that ignores cancellation");
    }

    private static void Timeline()
    {
        var now = DateTimeOffset.UtcNow;
        var play = new Reading(Kind.Music, Playback.Playing, 2);
        Check(Monitor.Project(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(11), TimeSpan.FromSeconds(3),
            now.AddSeconds(-2), now, play) == new Timing(6000, 10_000, 2), "project rate and start offset");
        Check(Monitor.Project(TimeSpan.Zero, TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(9),
            now.AddSeconds(-2), now, play)?.PositionMs == 10_000, "project clamp");
        Check(Monitor.Project(TimeSpan.Zero, TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(1),
            now, now, play)?.PositionMs == 1000, "reset on seek");
        Check(Monitor.Project(TimeSpan.Zero, TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(1),
            now.AddDays(-2), now, play) is null, "hide stale timing");
        Check(Monitor.Project(TimeSpan.Zero, TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(1),
            now.AddSeconds(-2), now, play with { Playback = Playback.Paused }) == new Timing(1000, 10_000, 0), "freeze paused");
        Console.WriteLine("PASS native timeline projection, seeking, clamping, stale timing and pause");
    }

    private static async Task RasterChecks()
    {
        var bytes = Convert.FromBase64String(Png);
        Check((await Raster.Validate(bytes, CancellationToken.None))?.Bytes.SequenceEqual(bytes) == true,
            "fabricated PNG full decode and original bytes");
        Check(await Raster.Validate(new byte[Raster.MaxBytes + 1], CancellationToken.None) is null, "oversized raster");
        Check(await Raster.Validate(new byte[64], CancellationToken.None) is null, "wrong format");
        Check(await Raster.Validate(bytes[..^6], CancellationToken.None) is null, "truncated PNG");
        var jpeg = await MakeJpeg();
        Check((await Raster.Validate(jpeg, CancellationToken.None))?.Bytes.SequenceEqual(jpeg) == true,
            "fabricated JPEG full decode and original bytes");
        Console.WriteLine("PASS native full PNG/JPEG decode, byte preservation and corrupt/oversized raster rejection");
    }

    private static async Task<byte[]> MakeJpeg()
    {
        using var memory = new InMemoryRandomAccessStream();
        var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId, memory);
        encoder.SetPixelData(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore, 2, 1, 96, 96,
            [0, 0, 255, 255, 0, 255, 0, 255]);
        await encoder.FlushAsync();
        using var input = memory.GetInputStreamAt(0);
        using var reader = new DataReader(input);
        var bytes = new byte[await reader.LoadAsync((uint)memory.Size)];
        reader.ReadBytes(bytes);
        return bytes;
    }

    private static async Task Until(Func<bool> ready, int timeoutMs = 2000)
    {
        var time = Stopwatch.StartNew();
        while (!ready())
        {
            if (time.ElapsedMilliseconds > timeoutMs) throw new InvalidOperationException("fixture timed out");
            await Task.Delay(1);
        }
    }

    private static void Check(bool condition, string description)
    {
        if (!condition) throw new InvalidOperationException(description);
    }
}
