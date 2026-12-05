package com.neevora.music;

import android.media.audiofx.BassBoost;
import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.Equalizer;
import android.os.Build;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;

/**
 * Android's own equalizer and bass boost, on Neevora's background player
 * (PlaybackService). The page sends the same 7 bands it uses for its web
 * equalizer; they're spread over however many bands this phone's equalizer
 * has. Phones without an equalizer or bass boost simply play without them.
 * YouTube's player is a sealed web frame, so none of this reaches it.
 */
final class SoundEffects {

    static final int[] BANDS = {60, 170, 400, 1000, 2500, 6000, 12000}; // Hz, as on the page

    private static float[] gains = new float[BANDS.length]; // dB, -12..12
    private static float bass = 0f; // dB, 0..12
    private static int session = 0;
    private static Equalizer eq;
    private static BassBoost boost;
    private static boolean eqWorks = true;
    private static boolean boostWorks = true;
    // Smart volume balance (DynamicsProcessing, Android 9+). Kept as Object so
    // older phones never load the class.
    private static boolean leveling = false;
    private static boolean levelWorks = true;
    private static Object leveler;

    private SoundEffects() {}

    /** The player's audio session: effects follow it. */
    static synchronized void attach(int audioSession) {
        release();
        session = audioSession;
        apply();
        applyLeveling();
    }

    /** Smart volume balance on or off; false when this phone can't do it. */
    static synchronized boolean setLeveling(boolean on) {
        leveling = on;
        applyLeveling();
        return levelingSupported();
    }

    static boolean levelingSupported() {
        return Build.VERSION.SDK_INT >= 28 && levelWorks;
    }

    private static void applyLeveling() {
        if (session == 0 || !levelingSupported()) return;
        try {
            if (leveling && leveler == null) leveler = Leveler.create(session);
            else if (!leveling && leveler != null) {
                Leveler.release(leveler);
                leveler = null;
            }
        } catch (Throwable t) {
            // This phone doesn't have it: play without.
            levelWorks = false;
            leveler = null;
        }
    }

    @RequiresApi(28)
    private static final class Leveler {

        // A gentle compressor (loud songs down, quiet ones up a little) and a
        // limiter after it, so the extra gain never clips.
        static Object create(int session) {
            DynamicsProcessing.Config.Builder b = new DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION, 2,
                false, 0, // no pre-EQ
                true, 1, // one compressor band over everything
                false, 0, // no post-EQ
                true); // limiter
            // inUse, cutoff Hz, attack ms, release ms, ratio, threshold dB, knee dB, noise gate dB, expander ratio, pre gain, post gain
            DynamicsProcessing.Mbc mbc = new DynamicsProcessing.Mbc(true, true, 1);
            mbc.setBand(0, new DynamicsProcessing.MbcBand(true, 20000f, 20f, 300f, 3f, -24f, 8f, -90f, 1f, 0f, 4f));
            b.setMbcAllChannelsTo(mbc);
            // inUse, enabled, link group, attack ms, release ms, ratio, threshold dB, post gain
            b.setLimiterAllChannelsTo(new DynamicsProcessing.Limiter(true, true, 0, 1f, 60f, 10f, -2f, 0f));
            DynamicsProcessing dp = new DynamicsProcessing(0, session, b.build());
            dp.setEnabled(true);
            return dp;
        }

        static void release(Object dp) {
            ((DynamicsProcessing) dp).release();
        }
    }

    static synchronized void set(float[] g, float b) {
        if (g != null && g.length == BANDS.length) gains = g.clone();
        bass = Math.max(0f, Math.min(12f, b));
        apply();
    }

    static synchronized void release() {
        try {
            if (eq != null) eq.release();
        } catch (Throwable ignored) {
            // already gone
        }
        try {
            if (boost != null) boost.release();
        } catch (Throwable ignored) {
            // already gone
        }
        try {
            if (leveler != null) Leveler.release(leveler);
        } catch (Throwable ignored) {
            // already gone
        }
        eq = null;
        boost = null;
        leveler = null;
        session = 0;
    }

    private static boolean flat() {
        for (float g : gains) if (Math.abs(g) > 0.01f) return false;
        return bass < 0.01f;
    }

    // The page's curve at any frequency (straight lines between bands on a log scale).
    private static float curveAt(float hz) {
        if (hz <= BANDS[0]) return gains[0];
        for (int i = 1; i < BANDS.length; i++) {
            if (hz <= BANDS[i]) {
                double t = (Math.log(hz) - Math.log(BANDS[i - 1])) / (Math.log(BANDS[i]) - Math.log(BANDS[i - 1]));
                return (float) (gains[i - 1] + t * (gains[i] - gains[i - 1]));
            }
        }
        return gains[BANDS.length - 1];
    }

    private static void apply() {
        if (session == 0) return;
        boolean on = !flat();
        boolean boosting = false;
        try {
            if (boostWorks && boost == null && bass > 0) boost = new BassBoost(0, session);
            if (boost != null) {
                boosting = boost.getStrengthSupported() && bass > 0;
                if (boost.getStrengthSupported()) boost.setStrength((short) Math.round(bass / 12f * 1000f));
                boost.setEnabled(boosting);
            }
        } catch (Throwable t) {
            boostWorks = false;
            boost = null;
            boosting = false;
        }
        try {
            if (eqWorks && eq == null && on) eq = new Equalizer(0, session);
            if (eq != null) {
                short[] range = eq.getBandLevelRange();
                short n = eq.getNumberOfBands();
                float[] want = new float[n];
                float peak = 0f;
                for (short i = 0; i < n; i++) {
                    float hz = eq.getCenterFreq(i) / 1000f;
                    float db = curveAt(hz);
                    // No bass boost effect on this phone: lift the low bands instead.
                    if (!boosting && bass > 0) db += bass * (hz <= 110 ? 1f : hz >= 400 ? 0f : (400 - hz) / 290f);
                    want[i] = db;
                    peak = Math.max(peak, db);
                }
                // Like the page: turn everything down a little when boosting, so it doesn't distort.
                float pre = peak > 0 ? peak / 2f : 0f;
                for (short i = 0; i < n; i++) {
                    int mb = Math.round((want[i] - pre) * 100f);
                    eq.setBandLevel(i, (short) Math.max(range[0], Math.min(range[1], mb)));
                }
                eq.setEnabled(on);
            }
        } catch (Throwable t) {
            eqWorks = false;
            eq = null;
        }
    }

    /** What this phone supports, for the settings page. */
    static synchronized JSObject info() {
        JSObject o = new JSObject();
        o.put("equalizer", eqWorks);
        o.put("bassBoost", boostWorks);
        o.put("active", eq != null && eqActive());
        o.put("bands", eq != null ? eq.getNumberOfBands() : 0);
        o.put("session", session);
        o.put("leveling", leveling && leveler != null);
        o.put("levelingSupported", levelingSupported());
        return o;
    }

    private static boolean eqActive() {
        try {
            return eq.getEnabled();
        } catch (Throwable t) {
            return false;
        }
    }
}
