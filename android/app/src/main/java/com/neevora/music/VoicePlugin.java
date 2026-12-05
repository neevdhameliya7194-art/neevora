package com.neevora.music;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;

/**
 * Spoken mood commands ("udaas gaane bajao", "ગરબા વગાડો"), using the phone's
 * own speech recogniser (free, part of Android / the Google app). Neevora
 * never records audio itself; it only receives the words the phone heard.
 */
@CapacitorPlugin(name = "NeevoraVoice")
public class VoicePlugin extends Plugin {

    private boolean available() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        return SpeechRecognizer.isRecognitionAvailable(getContext()) || i.resolveActivity(getContext().getPackageManager()) != null;
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject o = new JSObject();
        o.put("available", available());
        call.resolve(o);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (!available()) {
            call.reject("Speech recognition isn't available on this phone", "unavailable");
            return;
        }
        String lang = call.getString("lang", "en-IN");
        if (!lang.matches("^(en|hi|gu)-IN$")) lang = "en-IN";
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        i.putExtra(RecognizerIntent.EXTRA_PROMPT, call.getString("prompt", "Say a mood"));
        try {
            startActivityForResult(call, i, "heard");
        } catch (Exception e) {
            call.reject("Speech recognition isn't available on this phone", "unavailable");
        }
    }

    @ActivityCallback
    private void heard(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject o = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            o.put("text", "");
            call.resolve(o);
            return;
        }
        ArrayList<String> words = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        o.put("text", words != null && !words.isEmpty() ? words.get(0) : "");
        call.resolve(o);
    }
}
