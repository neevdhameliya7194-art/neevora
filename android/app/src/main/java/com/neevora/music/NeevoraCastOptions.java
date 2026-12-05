package com.neevora.music;

import android.content.Context;
import com.google.android.gms.cast.CastMediaControlIntent;
import com.google.android.gms.cast.framework.OptionsProvider;
import com.google.android.gms.cast.framework.SessionProvider;
import java.util.List;

/** Google Cast setup: the standard media receiver plays songs on the TV or speaker. */
public class NeevoraCastOptions implements OptionsProvider {

    @Override
    public com.google.android.gms.cast.framework.CastOptions getCastOptions(Context context) {
        return new com.google.android.gms.cast.framework.CastOptions.Builder()
            .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
            .setStopReceiverApplicationWhenEndingSession(true)
            .build();
    }

    @Override
    public List<SessionProvider> getAdditionalSessionProviders(Context context) {
        return null;
    }
}
