package com.neevora.music;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.security.keystore.UserNotAuthenticatedException;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The Private Listening Vault's lock. The vault's contents are encrypted with
 * a key that lives in Android's hardware-backed Keystore and only works for a
 * minute after the listener unlocks the phone's way (fingerprint, face, PIN,
 * pattern or password). There is no Neevora password: nothing secret is stored
 * anywhere but the Keystore, so a copied app folder can't be opened.
 */
@CapacitorPlugin(name = "NeevoraVault")
public class VaultPlugin extends Plugin {

    private static final String ALIAS = "neevora_vault";
    private static final String STORE = "AndroidKeyStore";
    private static final int UNLOCK_SECONDS = 60;

    /* ---------- Status ---------- */

    @PluginMethod
    public void status(PluginCall call) {
        Context ctx = getContext();
        JSObject o = new JSObject();
        o.put("secure", deviceSecure());
        boolean bio = false;
        try {
            bio = BiometricManager.from(ctx).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
        } catch (Throwable ignored) {
            // no fingerprint or face hardware
        }
        o.put("biometric", bio);
        o.put("hasKey", hasKey());
        call.resolve(o);
    }

    private boolean deviceSecure() {
        KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isDeviceSecure();
    }

    private static boolean hasKey() {
        try {
            KeyStore ks = KeyStore.getInstance(STORE);
            ks.load(null);
            return ks.containsAlias(ALIAS);
        } catch (Exception e) {
            return false;
        }
    }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(STORE);
        ks.load(null);
        return (SecretKey) ks.getKey(ALIAS, null);
    }

    // AES-256-GCM, usable only for a minute after the listener proves it's them.
    private static void createKey() throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            // Adding a new fingerprint shouldn't lock the listener out of their own vault.
            .setInvalidatedByBiometricEnrollment(false);
        if (Build.VERSION.SDK_INT >= 30) {
            b.setUserAuthenticationParameters(UNLOCK_SECONDS, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
        } else {
            setValidity(b);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        kg.init(b.build());
        kg.generateKey();
    }

    @SuppressWarnings("deprecation")
    private static void setValidity(KeyGenParameterSpec.Builder b) {
        b.setUserAuthenticationValidityDurationSeconds(UNLOCK_SECONDS);
    }

    /* ---------- Unlock (fingerprint, face or the phone's PIN / pattern / password) ---------- */

    @PluginMethod
    public void unlock(PluginCall call) {
        if (!deviceSecure()) {
            call.reject("Set a screen lock on this phone to use the Private Vault", "no_lock");
            return;
        }
        try {
            if (!hasKey()) createKey();
        } catch (Exception e) {
            call.reject("Couldn't create the vault key", "failed", e);
            return;
        }
        String title = call.getString("title", "Unlock your Private Vault");
        String subtitle = call.getString("subtitle", "");
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Neevora isn't on screen", "failed");
            return;
        }

        if (Build.VERSION.SDK_INT < 28) {
            // Android 7–8: the phone's own lock screen check.
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            @SuppressWarnings("deprecation")
            Intent i = km.createConfirmDeviceCredentialIntent(title, subtitle == null || subtitle.isEmpty() ? null : subtitle);
            if (i == null) {
                call.reject("Set a screen lock on this phone to use the Private Vault", "no_lock");
                return;
            }
            startActivityForResult(call, i, "confirmed");
            return;
        }

        int allowed = Build.VERSION.SDK_INT >= 30
            ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            // Android 9–10 can't combine strong biometrics with the PIN fallback.
            : BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setAllowedAuthenticators(allowed);
                if (subtitle != null && !subtitle.isEmpty()) info.setSubtitle(subtitle);
                BiometricPrompt prompt = new BiometricPrompt((FragmentActivity) activity, ContextCompat.getMainExecutor(activity), new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        call.resolve(new JSObject().put("ok", true));
                    }

                    @Override
                    public void onAuthenticationError(int code, @NonNull CharSequence message) {
                        boolean cancelled = code == BiometricPrompt.ERROR_USER_CANCELED
                            || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                            || code == BiometricPrompt.ERROR_CANCELED;
                        call.reject(message.toString(), cancelled ? "cancelled" : "failed");
                    }
                    // onAuthenticationFailed: one finger that didn't match; the prompt stays up.
                });
                prompt.authenticate(info.build());
            } catch (Throwable t) {
                call.reject("Couldn't show the unlock prompt", "failed");
            }
        });
    }

    @ActivityCallback
    private void confirmed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK) call.resolve(new JSObject().put("ok", true));
        else call.reject("Unlock cancelled", "cancelled");
    }

    /* ---------- Encrypt / decrypt (needs a recent unlock) ---------- */

    @PluginMethod
    public void encrypt(PluginCall call) {
        String text = call.getString("text", "");
        try {
            SecretKey k = key();
            if (k == null) {
                call.reject("The vault is locked", "locked");
                return;
            }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, k);
            byte[] iv = c.getIV();
            byte[] out = c.doFinal(text.getBytes(StandardCharsets.UTF_8));
            byte[] all = new byte[iv.length + out.length];
            System.arraycopy(iv, 0, all, 0, iv.length);
            System.arraycopy(out, 0, all, iv.length, out.length);
            call.resolve(new JSObject().put("data", Base64.encodeToString(all, Base64.NO_WRAP)));
        } catch (Exception e) {
            fail(call, e);
        }
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        String data = call.getString("data", "");
        try {
            SecretKey k = key();
            if (k == null) {
                call.reject("The vault is locked", "locked");
                return;
            }
            byte[] all = Base64.decode(data, Base64.NO_WRAP);
            if (all.length < 12 + 16) {
                call.reject("That isn't vault data", "failed");
                return;
            }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, all, 0, 12));
            byte[] out = c.doFinal(all, 12, all.length - 12);
            call.resolve(new JSObject().put("text", new String(out, StandardCharsets.UTF_8)));
        } catch (Exception e) {
            fail(call, e);
        }
    }

    private static void fail(PluginCall call, Exception e) {
        // Checked first: it's a kind of InvalidKeyException, like the "locked" one.
        if (e instanceof KeyPermanentlyInvalidatedException) {
            call.reject("The vault key is no longer valid (the screen lock was removed)", "invalidated");
        } else if (e instanceof UserNotAuthenticatedException) {
            call.reject("The vault is locked", "locked");
        } else {
            call.reject("Couldn't open the vault data", "failed", e);
        }
    }

    /* ---------- Reset and screen privacy ---------- */

    @PluginMethod
    public void reset(PluginCall call) {
        try {
            KeyStore ks = KeyStore.getInstance(STORE);
            ks.load(null);
            if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("Couldn't reset the vault", "failed", e);
        }
    }

    // No screenshots, screen recordings or recent-apps thumbnail while the vault is open.
    @PluginMethod
    public void secure(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve(new JSObject().put("on", false));
            return;
        }
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve(new JSObject().put("on", on));
        });
    }
}
