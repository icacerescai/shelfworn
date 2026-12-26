// SPDX-License-Identifier: GPL-3.0-or-later
using System.Buffers.Binary;
using Windows.Graphics.Imaging;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;

namespace Shelfworn.Media;

internal sealed class WindowsSessions : ISessions
{
    private readonly Manager manager;
    private readonly Dictionary<Session, WindowsSession> known = new(ReferenceEqualityComparer.Instance);
    public event Action? Changed;

    private WindowsSessions(Manager manager)
    {
        this.manager = manager;
        manager.SessionsChanged += OnSessions;
        manager.CurrentSessionChanged += OnCurrent;
    }

    public static async Task<ISessions> Open(CancellationToken token) =>
        new WindowsSessions(await Manager.RequestAsync().AsTask(token));

    private void OnSessions(Manager _, SessionsChangedEventArgs args) => Changed?.Invoke();
    private void OnCurrent(Manager _, CurrentSessionChangedEventArgs args) => Changed?.Invoke();

    public (IReadOnlyList<ISession>, ISession?) Read()
    {
        var sessions = manager.GetSessions().Take(128).ToArray();
        var current = manager.GetCurrentSession();
        if (current is not null && !sessions.Contains(current, ReferenceEqualityComparer.Instance))
            current = null;
        foreach (var removed in known.Keys.Where(session => !sessions.Contains(session, ReferenceEqualityComparer.Instance)).ToArray())
        {
            known[removed].Dispose();
            known.Remove(removed);
        }
        foreach (var session in sessions)
        {
            if (!known.ContainsKey(session)) known.Add(session, new WindowsSession(session));
        }
        return (sessions.Select(session => (ISession)known[session]).ToArray(),
            current is null ? null : known[current]);
    }

    public void Dispose()
    {
        manager.SessionsChanged -= OnSessions;
        manager.CurrentSessionChanged -= OnCurrent;
        foreach (var session in known.Values) session.Dispose();
        known.Clear();
        Changed = null;
    }
}

internal sealed class WindowsSession : ISession
{
    private readonly Session session;
    public event Action<SessionChange>? Changed;

    public WindowsSession(Session session)
    {
        this.session = session;
        Label = session.SourceAppUserModelId;
        session.MediaPropertiesChanged += OnMedia;
        session.PlaybackInfoChanged += OnPlayback;
        session.TimelinePropertiesChanged += OnTimeline;
    }

    public string Label { get; }
    private void OnMedia(Session _, MediaPropertiesChangedEventArgs args) => Changed?.Invoke(SessionChange.Media);
    private void OnPlayback(Session _, PlaybackInfoChangedEventArgs args) => Changed?.Invoke(SessionChange.Playback);
    private void OnTimeline(Session _, TimelinePropertiesChangedEventArgs args) => Changed?.Invoke(SessionChange.Timeline);

    public Reading ReadPlayback()
    {
        var playback = session.GetPlaybackInfo();
        var kind = playback?.PlaybackType switch
        {
            MediaPlaybackType.Music => Kind.Music,
            MediaPlaybackType.Video => Kind.Video,
            _ => Kind.Unknown
        };
        var status = playback?.PlaybackStatus switch
        {
            GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing => Playback.Playing,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused => Playback.Paused,
            _ => Playback.Other
        };
        var controls = playback?.Controls;
        var caps = controls is null ? default : new Capabilities(
            controls.IsPlayEnabled, controls.IsPauseEnabled, controls.IsPreviousEnabled,
            controls.IsNextEnabled, controls.IsPlaybackPositionEnabled);
        return new(kind, status, playback?.PlaybackRate, caps);
    }

    public Timing? ReadTimeline(Reading reading)
    {
        var timeline = session.GetTimelineProperties();
        if (timeline is null) return null;
        var timing = Monitor.Project(timeline.StartTime, timeline.EndTime, timeline.Position, timeline.LastUpdatedTime,
            DateTimeOffset.UtcNow, reading);
        if (timing is not Timing projected || !reading.Capabilities.Seek) return timing;
        var start = timeline.StartTime.Ticks;
        var min = Math.Max(start, timeline.MinSeekTime.Ticks);
        var max = Math.Min(timeline.EndTime.Ticks, timeline.MaxSeekTime.Ticks);
        if (start < 0 || max <= min) return timing;
        var minMs = min == start ? 0 : (min - start - 1) / TimeSpan.TicksPerMillisecond + 1;
        var maxMs = (max - start) / TimeSpan.TicksPerMillisecond;
        return minMs < maxMs ? projected with { Seek = new(start, minMs, maxMs) } : timing;
    }

    public Task<bool> RunControl(ControlAction action, long? ticks, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        return action switch
        {
            ControlAction.Play => session.TryPlayAsync().AsTask(token),
            ControlAction.Pause => session.TryPauseAsync().AsTask(token),
            ControlAction.Previous => session.TrySkipPreviousAsync().AsTask(token),
            ControlAction.Next => session.TrySkipNextAsync().AsTask(token),
            ControlAction.Seek when ticks is long position => session.TryChangePlaybackPositionAsync(position).AsTask(token),
            _ => Task.FromResult(false)
        };
    }

    public async Task<Track?> ReadTrack(CancellationToken token)
    {
        var properties = await session.TryGetMediaPropertiesAsync().AsTask(token);
        if (properties is null) return null;
        var thumbnail = properties.Thumbnail;
        return new(properties.Title, properties.Artist, properties.AlbumTitle,
            cancellation => Raster.Read(thumbnail, cancellation));
    }

    public void Dispose()
    {
        session.MediaPropertiesChanged -= OnMedia;
        session.PlaybackInfoChanged -= OnPlayback;
        session.TimelinePropertiesChanged -= OnTimeline;
        Changed = null;
    }
}

internal static class Raster
{
    // Leaves space for the MIME prefix and Base64 expansion under 512 KiB.
    internal const int MaxBytes = 380 * 1024;
    private static ReadOnlySpan<byte> PngMagic => [137, 80, 78, 71, 13, 10, 26, 10];

    public static async Task<Art?> Read(IRandomAccessStreamReference? reference, CancellationToken token)
    {
        if (reference is null) return null;
        try
        {
            using var stream = await reference.OpenReadAsync().AsTask(token);
            if (stream.Size == 0 || stream.Size > MaxBytes) return null;
            using var input = stream.GetInputStreamAt(0);
            using var reader = new DataReader(input);
            var size = (uint)stream.Size;
            if (size > MaxBytes || await reader.LoadAsync(size).AsTask(token) != size) return null;
            var bytes = new byte[size];
            reader.ReadBytes(bytes);
            return await Validate(bytes, token);
        }
        catch (Exception error) when (error is not OperationCanceledException &&
            error is not UnauthorizedAccessException && error.HResult != unchecked((int)0x80070005))
        {
            return null;
        }
    }

    internal static async Task<Art?> Validate(byte[] bytes, CancellationToken token)
    {
        if (bytes.Length < 12 || bytes.Length > MaxBytes) return null;
        bool png = bytes.AsSpan(0, 8).SequenceEqual(PngMagic);
        bool jpeg = bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[^2] == 0xff && bytes[^1] == 0xd9;
        if (png ? !StaticPng(bytes) : !jpeg) return null;

        using var memory = new InMemoryRandomAccessStream();
        using (var writer = new DataWriter(memory))
        {
            writer.WriteBytes(bytes);
            await writer.StoreAsync().AsTask(token);
            writer.DetachStream();
        }
        memory.Seek(0);
        var codec = png ? BitmapDecoder.PngDecoderId : BitmapDecoder.JpegDecoderId;
        var decoder = await BitmapDecoder.CreateAsync(codec, memory).AsTask(token);
        if (decoder.FrameCount != 1 || decoder.PixelWidth is 0 or > 2048 || decoder.PixelHeight is 0 or > 2048) return null;
        using var decoded = await decoder.GetSoftwareBitmapAsync().AsTask(token);
        return new(png ? "image/png" : "image/jpeg", bytes);
    }

    private static bool StaticPng(ReadOnlySpan<byte> bytes)
    {
        bool data = false;
        for (int offset = 8; offset <= bytes.Length - 12;)
        {
            uint length = BinaryPrimitives.ReadUInt32BigEndian(bytes[offset..]);
            if (length > bytes.Length - offset - 12) return false;
            var chunk = bytes.Slice(offset + 4, 4);
            if (offset == 8 && (length != 13 || !chunk.SequenceEqual("IHDR"u8))) return false;
            if (offset != 8 && chunk.SequenceEqual("IHDR"u8)) return false;
            if (chunk.SequenceEqual("acTL"u8) || chunk.SequenceEqual("fcTL"u8) || chunk.SequenceEqual("fdAT"u8)) return false;
            if (chunk.SequenceEqual("IDAT"u8)) data |= length > 0;
            offset += 12 + (int)length;
            if (chunk.SequenceEqual("IEND"u8)) return data && length == 0 && offset == bytes.Length;
        }
        return false;
    }
}
