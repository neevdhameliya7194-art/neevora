package com.neevora.music;

import androidx.annotation.OptIn;
import androidx.media3.common.Format;
import androidx.media3.common.Timeline;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.LoadControl;
import androidx.media3.exoplayer.analytics.PlayerId;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.TrackGroupArray;
import androidx.media3.exoplayer.trackselection.ExoTrackSelection;
import androidx.media3.exoplayer.upstream.Allocator;

/**
 * Android's usual buffering rules, with one change for little internet: when the
 * song's data arrives slower than the song plays, a stop to buffer waits for a
 * longer stretch of the song (about 20 s) before carrying on. Fewer, longer
 * pauses instead of stopping every second or two. On a normal connection
 * nothing changes.
 */
@OptIn(markerClass = UnstableApi.class)
final class SlowNetLoadControl implements LoadControl {

    private static final long SLOW_STRETCH_US = 20_000_000L;

    private final LoadControl base;
    private volatile int songKbps = 320; // until the song's real bitrate is known

    SlowNetLoadControl(LoadControl base) {
        this.base = base;
    }

    @Override
    public boolean shouldStartPlayback(Parameters p) {
        if (!base.shouldStartPlayback(p)) return false;
        if (!p.rebuffering) return true; // the first start stays quick
        long speed = DataUsage.recentKbps();
        long needed = (long) (songKbps * Math.max(0.25f, p.playbackSpeed));
        if (speed <= 0 || speed >= needed) return true; // keeping up (or not streaming)
        return p.bufferedDurationUs >= SLOW_STRETCH_US;
    }

    @Override
    public void onTracksSelected(Parameters p, TrackGroupArray groups, ExoTrackSelection[] selections) {
        for (ExoTrackSelection s : selections) {
            if (s == null) continue;
            Format f = s.getSelectedFormat();
            int bps = f.averageBitrate > 0 ? f.averageBitrate : f.bitrate;
            if (bps > 0) {
                songKbps = Math.max(32, bps / 1000);
                break;
            }
        }
        base.onTracksSelected(p, groups, selections);
    }

    @Override
    public void onPrepared(PlayerId playerId) {
        base.onPrepared(playerId);
    }

    @Override
    public void onStopped(PlayerId playerId) {
        base.onStopped(playerId);
    }

    @Override
    public void onReleased(PlayerId playerId) {
        base.onReleased(playerId);
    }

    @Override
    public Allocator getAllocator(PlayerId playerId) {
        return base.getAllocator(playerId);
    }

    @Override
    public long getBackBufferDurationUs(PlayerId playerId) {
        return base.getBackBufferDurationUs(playerId);
    }

    @Override
    public boolean retainBackBufferFromKeyframe(PlayerId playerId) {
        return base.retainBackBufferFromKeyframe(playerId);
    }

    @Override
    public boolean shouldContinueLoading(Parameters p) {
        return base.shouldContinueLoading(p);
    }

    @Override
    public boolean shouldContinuePreloading(PlayerId playerId, Timeline timeline, MediaSource.MediaPeriodId id, long bufferedDurationUs) {
        return base.shouldContinuePreloading(playerId, timeline, id, bufferedDurationUs);
    }
}
