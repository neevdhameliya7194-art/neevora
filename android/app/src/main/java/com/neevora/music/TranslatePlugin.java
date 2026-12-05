package com.neevora.music;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.nl.languageid.IdentifiedLanguage;
import com.google.mlkit.nl.languageid.LanguageIdentification;
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions;
import com.google.mlkit.nl.languageid.LanguageIdentifier;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Lyrics translation that runs on the phone (Google ML Kit, free, no account
 * or cloud): which language a text is in, and a translation into another.
 * Each language's model (about 30 MB) downloads once, then works offline.
 * Work happens on its own thread so a model download never holds up the
 * player's calls.
 */
@CapacitorPlugin(name = "NeevoraTranslate")
public class TranslatePlugin extends Plugin {

    private final ExecutorService work = Executors.newSingleThreadExecutor();

    /* ---------- Which language is this? ---------- */

    @PluginMethod
    public void identify(PluginCall call) {
        String text = call.getString("text", "");
        work.execute(() -> {
            LanguageIdentifier id = LanguageIdentification.getClient(new LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.3f).build());
            try {
                List<IdentifiedLanguage> found = new ArrayList<>(Tasks.await(id.identifyPossibleLanguages(text == null ? "" : text), 30, TimeUnit.SECONDS));
                found.sort((a, b) -> Float.compare(b.getConfidence(), a.getConfidence()));
                JSArray all = new JSArray();
                for (int i = 0; i < Math.min(3, found.size()); i++) {
                    IdentifiedLanguage l = found.get(i);
                    if ("und".equals(l.getLanguageTag())) continue;
                    JSObject o = new JSObject();
                    o.put("lang", l.getLanguageTag());
                    o.put("confidence", l.getConfidence());
                    all.put(o);
                }
                IdentifiedLanguage top = found.isEmpty() ? null : found.get(0);
                JSObject r = new JSObject();
                r.put("lang", top == null ? "und" : top.getLanguageTag());
                r.put("confidence", top == null || "und".equals(top.getLanguageTag()) ? 0 : top.getConfidence());
                r.put("all", all);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Couldn't tell the language", "failed", e);
            } finally {
                id.close();
            }
        });
    }

    /* ---------- Translate ---------- */

    // "hi", "hi-IN" or "zh-Hans" -> ML Kit's code, or null when it has no model for it.
    private static String mlkit(String tag) {
        if (tag == null || tag.isEmpty()) return null;
        String code = TranslateLanguage.fromLanguageTag(tag);
        if (code == null && tag.contains("-")) code = TranslateLanguage.fromLanguageTag(tag.substring(0, tag.indexOf('-')));
        return code;
    }

    @PluginMethod
    public void translate(PluginCall call) {
        String text = call.getString("text", "");
        String fromTag = call.getString("from", "");
        String toTag = call.getString("to", "en");
        boolean wifiOnly = Boolean.TRUE.equals(call.getBoolean("wifiOnly", false));
        work.execute(() -> {
            String source = fromTag;
            try {
                // No source language given: work it out first.
                if (source == null || source.isEmpty() || "und".equals(source) || "auto".equals(source)) {
                    LanguageIdentifier id = LanguageIdentification.getClient();
                    try {
                        source = Tasks.await(id.identifyLanguage(text == null ? "" : text), 30, TimeUnit.SECONDS);
                    } finally {
                        id.close();
                    }
                }
            } catch (Exception e) {
                source = "und";
            }
            String from = mlkit(source);
            String to = mlkit(toTag);
            if (from == null || to == null) {
                call.reject("Translation between these languages isn't available on the phone", "unsupported");
                return;
            }
            if (from.equals(to) || text == null || text.trim().isEmpty()) {
                call.resolve(new JSObject().put("text", text == null ? "" : text));
                return;
            }
            Translator t = Translation.getClient(new TranslatorOptions.Builder().setSourceLanguage(from).setTargetLanguage(to).build());
            try {
                if (wifiOnly && !DataUsage.isWifi(getContext()) && !(downloaded(from) && downloaded(to))) {
                    call.reject("The translation model downloads on Wi-Fi only", "needs_wifi");
                    return;
                }
                DownloadConditions.Builder cond = new DownloadConditions.Builder();
                if (wifiOnly) cond.requireWifi();
                Tasks.await(t.downloadModelIfNeeded(cond.build()), 10, TimeUnit.MINUTES);
                // Line by line, so the lyrics keep their shape.
                String[] lines = text.split("\n", -1);
                StringBuilder out = new StringBuilder();
                for (int i = 0; i < lines.length; i++) {
                    if (i > 0) out.append('\n');
                    String line = lines[i];
                    if (line.trim().isEmpty()) out.append(line);
                    else out.append(Tasks.await(t.translate(line), 60, TimeUnit.SECONDS));
                }
                call.resolve(new JSObject().put("text", out.toString()));
            } catch (Exception e) {
                call.reject("Couldn't translate", "failed", e);
            } finally {
                t.close();
            }
        });
    }

    private static boolean downloaded(String code) throws Exception {
        if (TranslateLanguage.ENGLISH.equals(code)) return true; // always on the phone
        return Tasks.await(RemoteModelManager.getInstance().isModelDownloaded(new TranslateRemoteModel.Builder(code).build()), 30, TimeUnit.SECONDS);
    }

    /* ---------- Downloaded language models ---------- */

    @PluginMethod
    public void models(PluginCall call) {
        work.execute(() -> {
            try {
                Set<TranslateRemoteModel> got = Tasks.await(RemoteModelManager.getInstance().getDownloadedModels(TranslateRemoteModel.class), 30, TimeUnit.SECONDS);
                JSArray langs = new JSArray();
                for (TranslateRemoteModel m : got) langs.put(m.getLanguage());
                call.resolve(new JSObject().put("langs", langs));
            } catch (Exception e) {
                call.reject("Couldn't list the language models", "failed", e);
            }
        });
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        String code = mlkit(call.getString("lang", ""));
        if (code == null) {
            call.reject("No such language model", "unsupported");
            return;
        }
        work.execute(() -> {
            try {
                Tasks.await(RemoteModelManager.getInstance().deleteDownloadedModel(new TranslateRemoteModel.Builder(code).build()), 30, TimeUnit.SECONDS);
                call.resolve(new JSObject().put("ok", true));
            } catch (Exception e) {
                call.reject("Couldn't delete the language model", "failed", e);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        work.shutdown();
    }
}
