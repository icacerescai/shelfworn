// SPDX-License-Identifier: GPL-3.0-or-later
using System.Text;

namespace Shelfworn.Media;

internal enum Kind { Music, Unknown, Video }
internal enum Playback { Playing, Paused, Other }
internal enum SessionChange { Media, Playback, Timeline }
internal enum ControlAction { Play, Pause, Previous, Next, Seek }
internal readonly record struct Capabilities(bool Play, bool Pause, bool Previous, bool Next, bool Seek)
{
    public bool Allows(ControlAction action, Playback playback) => action switch
    {
        ControlAction.Play => Play && playback == Playback.Paused,
        ControlAction.Pause => Pause && playback == Playback.Playing,
        ControlAction.Previous => Previous,
        ControlAction.Next => Next,
        ControlAction.Seek => Seek,
        _ => false
    };
}
internal readonly record struct Reading(Kind Kind, Playback Playback, double? Rate, Capabilities Capabilities = default);
internal readonly record struct SeekWindow(long StartTicks, long MinMs, long MaxMs);
internal readonly record struct SeekBounds(long MinMs, long MaxMs);
internal readonly record struct Timing(double PositionMs, double DurationMs, double Rate, SeekWindow? Seek = null);
internal sealed record SelectedControls(string Selection, bool Play, bool Pause, bool Previous, bool Next, SeekBounds? Seek);
internal sealed record Track(string Title, string Artist, string Album, Func<CancellationToken, Task<Art?>> Artwork);
internal sealed record Art(string Mime, byte[] Bytes);
internal sealed record Source(string Id, string Label);
internal sealed record State(string Revision, string Status, string? SourceId, bool Manual, Source[] Sources,
    string Title, string Artist, string Album, double? PositionMs, double? DurationMs, double? Rate,
    long? SampledAtMs, bool HasArt, string? ArtRevision = null, SelectedControls? Controls = null);

internal interface ISession : IDisposable
{
    string Label { get; }
    event Action<SessionChange>? Changed;
    Reading ReadPlayback();
    Timing? ReadTimeline(Reading reading);
    Task<Track?> ReadTrack(CancellationToken token);
    Task<bool> RunControl(ControlAction action, long? ticks, CancellationToken token);
}

internal interface ISessions : IDisposable
{
    event Action? Changed;
    (IReadOnlyList<ISession> List, ISession? Current) Read();
}

internal sealed class Monitor : IDisposable
{
    private sealed class Candidate(string id, ISession session, Action<SessionChange> listener)
    {
        public string Id { get; } = id;
        public ISession Session { get; } = session;
        public Action<SessionChange> Listener { get; } = listener;
        public string Label { get; } = Clean(session.Label, 128);
        public Reading Reading { get; set; }
        public bool Listed => Reading.Kind != Kind.Video && Reading.Playback != Playback.Other;
        public int Priority => (Reading.Playback, Reading.Kind) switch
        {
            (Playback.Playing, Kind.Music) => 0,
            (Playback.Paused, Kind.Music) => 1,
            (Playback.Playing, _) => 2,
            _ => 3
        };
    }

    private readonly object gate = new();
    private readonly ISessions provider;
    private readonly List<Candidate> candidates = [];
    private long revision;
    private long artRevision;
    private Candidate? winner;
    private string? selection;
    private bool controlling;
    private string? manualId;
    private Track? track;
    private Art? art;
    private Timing? timing;
    private long? sampledAt;
    private CancellationTokenSource? read;
    private bool disposed;
    private State state = new("0", "unavailable", null, false, [], "", "", "", null, null, null, null, false);

    public event Action? Changed;

    public Monitor(ISessions provider)
    {
        this.provider = provider;
        provider.Changed += Reconcile;
        Reconcile();
    }

    public State Snapshot()
    {
        lock (gate) return state;
    }

    public Art? Artwork(string requestedRevision)
    {
        lock (gate) return state.ArtRevision == requestedRevision ? art : null;
    }

    public State? Select(string? id)
    {
        lock (gate)
        {
            if (id is not null)
            {
                Refresh();
                if (!state.Sources.Any(source => source.Id == id)) return null;
            }
            if (manualId != id && winner is not null) selection = Guid.NewGuid().ToString("N");
            manualId = id;
            Refresh();
            return id is null || state.SourceId == id ? state : null;
        }
    }

    public async Task<string> Control(string sourceId, string target, ControlAction action, long? positionMs, CancellationToken token)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(2));
        bool submitted = false;
        try
        {
            Task<bool> command;
            lock (gate)
            {
                if (disposed || winner?.Id != sourceId || selection != target) return "stale";
                if (controlling) return "busy";
                Refresh();
                var selected = winner;
                if (selected?.Id != sourceId || selection != target) return "stale";
                if (!selected.Reading.Capabilities.Allows(action, selected.Reading.Playback)) return "unsupported";
                long? ticks = null;
                if (action == ControlAction.Seek)
                {
                    if (selected.Session.ReadTimeline(selected.Reading)?.Seek is not SeekWindow window)
                        return "unsupported";
                    if (positionMs is not long position || position < window.MinMs || position > window.MaxMs)
                        return "invalid";
                    ticks = checked(window.StartTicks + position * TimeSpan.TicksPerMillisecond);
                }
                deadline.Token.ThrowIfCancellationRequested();
                // Submit against this exact session while selection changes are fenced.
                controlling = submitted = true;
                command = selected.Session.RunControl(action, ticks, deadline.Token);
            }
            return await command.WaitAsync(deadline.Token) ? "accepted" : "rejected";
        }
        catch (OperationCanceledException) { return "uncertain"; }
        catch (Exception) { return "rejected"; }
        finally
        {
            if (submitted)
            {
                lock (gate) controlling = false;
            }
        }
    }

    private static bool Denied(Exception error) =>
        error is UnauthorizedAccessException || error.HResult == unchecked((int)0x80070005);

    private void Reconcile()
    {
        lock (gate) Refresh();
    }

    private void Refresh(ISession? changedSession = null, SessionChange? change = null)
    {
        if (disposed) return;
        try
        {
            var (sessions, current) = provider.Read();
            foreach (var old in candidates.Where(candidate => !sessions.Contains(candidate.Session, ReferenceEqualityComparer.Instance)).ToArray())
            {
                old.Session.Changed -= old.Listener;
                candidates.Remove(old);
            }
            foreach (var session in sessions)
            {
                if (candidates.Any(candidate => ReferenceEquals(candidate.Session, session))) continue;
                void OnChanged(SessionChange kind)
                {
                    lock (gate) Refresh(session, kind);
                }
                var candidate = new Candidate($"s{Guid.NewGuid():N}", session, OnChanged);
                session.Changed += OnChanged;
                candidates.Add(candidate);
            }
            var oldReading = winner?.Reading;
            foreach (var candidate in candidates) candidate.Reading = candidate.Session.ReadPlayback();

            var ranked = candidates.Where(candidate => candidate.Listed)
                .OrderBy(candidate => candidate.Priority)
                .ThenByDescending(candidate => ReferenceEquals(candidate, winner))
                .ThenByDescending(candidate => ReferenceEquals(candidate.Session, current))
                .ToArray();
            var selected = ranked.FirstOrDefault(candidate => candidate.Id == manualId);
            if (selected is null) manualId = null;
            selected ??= ranked.FirstOrDefault();
            var sources = candidates.Where(candidate => candidate.Listed)
                .OrderByDescending(candidate => ReferenceEquals(candidate, selected))
                .Take(32).Select(candidate => new Source(candidate.Id, candidate.Label)).ToArray();

            bool winnerChanged = !ReferenceEquals(winner, selected);
            bool selectedEvent = selected is not null && ReferenceEquals(changedSession, selected.Session);
            bool mediaChanged = selectedEvent && change == SessionChange.Media;
            if (winnerChanged || mediaChanged || (selectedEvent && change is SessionChange.Timeline or SessionChange.Playback) ||
                selected?.Reading != oldReading)
            {
                timing = selected?.Session.ReadTimeline(selected.Reading);
                sampledAt = timing is null ? null : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            }
            if (winnerChanged || mediaChanged)
            {
                selection = selected is null ? null : Guid.NewGuid().ToString("N");
                if (winnerChanged) ClearTrack();
                else CancelRead();
                winner = selected;
                if (selected is not null)
                {
                    read = new CancellationTokenSource();
                    PublishWinner(sources);
                    _ = LoadTrack(selected, read.Token);
                    return;
                }
            }
            PublishWinner(sources);
        }
        catch (Exception error)
        {
            Fail(error);
        }
    }

    private void PublishWinner(Source[] sources, bool force = false)
    {
        if (winner is null)
        {
            Publish("idle", null, [], null, force);
            return;
        }
        Publish(winner.Reading.Playback == Playback.Playing ? "playing" : "paused",
            winner.Id, sources, timing, force);
    }

    private void PublishSelected(bool force = false) => PublishWinner(state.Sources, force);

    private async Task LoadTrack(Candidate selected, CancellationToken token)
    {
        bool metadataLoaded = false;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            var loaded = await selected.Session.ReadTrack(timeout.Token).WaitAsync(timeout.Token);
            lock (gate)
            {
                if (token.IsCancellationRequested) return;
                if (track?.Title != loaded?.Title || track?.Artist != loaded?.Artist || track?.Album != loaded?.Album)
                    SetArt(null);
                track = loaded;
                metadataLoaded = true;
                if (loaded is null) SetArt(null);
                PublishSelected();
            }
            if (loaded is null) return;
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            var image = await loaded.Artwork(timeout.Token).WaitAsync(timeout.Token);
            lock (gate)
            {
                if (token.IsCancellationRequested) return;
                SetArt(image);
                PublishSelected();
            }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception error)
        {
            lock (gate)
            {
                if (token.IsCancellationRequested) return;
                // Thumbnail failures leave valid text in place. A denied session clears everything.
                if (Denied(error) || !metadataLoaded) Fail(error);
                else
                {
                    SetArt(null);
                    PublishSelected();
                }
            }
        }
    }

    private void Fail(Exception error)
    {
        ClearTrack();
        winner = null;
        selection = null;
        timing = null;
        manualId = null;
        Publish(Denied(error) ? "denied" : "unavailable", null, [], null, false);
    }

    private void Publish(string status, string? id, Source[] sources, Timing? timing, bool force)
    {
        SelectedControls? controls = null;
        if (winner is Candidate active && selection is string selected)
        {
            var reading = active.Reading;
            var caps = reading.Capabilities;
            controls = new(selected, caps.Allows(ControlAction.Play, reading.Playback),
                caps.Allows(ControlAction.Pause, reading.Playback), caps.Previous, caps.Next,
                caps.Seek && timing?.Seek is SeekWindow seek ? new(seek.MinMs, seek.MaxMs) : null);
        }
        var proposed = new State(state.Revision, status, id, manualId is not null, sources,
            Clean(track?.Title, 384), Clean(track?.Artist, 384), Clean(track?.Album, 384),
            timing?.PositionMs, timing?.DurationMs, timing?.Rate, timing is null ? null : sampledAt, art is not null,
            art is null ? null : artRevision.ToString(System.Globalization.CultureInfo.InvariantCulture), controls);
        if (state.Sources.SequenceEqual(sources)) proposed = proposed with { Sources = state.Sources };
        if (!force && state == proposed) return;
        state = proposed with { Revision = (++revision).ToString(System.Globalization.CultureInfo.InvariantCulture) };
        Changed?.Invoke();
    }

    private static string Clean(string? value, int length)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var output = new StringBuilder(Math.Min(value.Length, length));
        foreach (var rune in value.EnumerateRunes())
        {
            if (output.Length + rune.Utf16SequenceLength > length) break;
            if (!Rune.IsControl(rune)) output.Append(rune);
        }
        return output.ToString();
    }

    private void CancelRead()
    {
        read?.Cancel();
        read?.Dispose();
        read = null;
    }

    private void ClearTrack()
    {
        CancelRead();
        track = null;
        SetArt(null);
    }

    private void SetArt(Art? next)
    {
        if (ReferenceEquals(art, next)) return;
        if (art is not null && next is not null && art.Mime == next.Mime &&
            art.Bytes.AsSpan().SequenceEqual(next.Bytes)) return;
        art = next;
        if (next is not null) artRevision++;
    }

    public void Dispose()
    {
        lock (gate)
        {
            if (disposed) return;
            disposed = true;
            provider.Changed -= Reconcile;
            foreach (var candidate in candidates) candidate.Session.Changed -= candidate.Listener;
            candidates.Clear();
            ClearTrack();
            winner = null;
            timing = null;
            manualId = null;
            state = new(state.Revision, "unavailable", null, false, [], "", "", "", null, null, null, null, false);
            Changed = null;
        }
        provider.Dispose();
    }

    internal static Timing? Project(TimeSpan start, TimeSpan end, TimeSpan position,
        DateTimeOffset updated, DateTimeOffset now, Reading reading)
    {
        var duration = (end - start).TotalMilliseconds;
        var elapsed = (now - updated).TotalMilliseconds;
        var offset = (position - start).TotalMilliseconds;
        if (duration <= 0 || duration > TimeSpan.FromDays(7).TotalMilliseconds || offset < 0 || offset > duration) return null;
        if (reading.Playback == Playback.Paused) return new(offset, duration, 0);
        if (reading.Rate is not double rate || !double.IsFinite(rate) || rate <= 0 || rate > 16 ||
            elapsed < -2000 || elapsed > TimeSpan.FromDays(1).TotalMilliseconds) return null;
        return new(Math.Clamp(offset + Math.Max(elapsed, 0) * rate, 0, duration), duration, rate);
    }
}
