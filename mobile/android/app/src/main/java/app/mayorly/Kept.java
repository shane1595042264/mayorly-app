package app.mayorly;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name = "Kept")
public class Kept extends Plugin {
    private static final String STORE = "AndroidKeyStore";
    private static final String ALIAS = "mayorly.kept";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("kept", Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
        if (existing != null) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }

    @PluginMethod
    public void put(PluginCall call) {
        try {
            String name = call.getString("name");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            cipher.updateAAD(name.getBytes(UTF_8));
            byte[] sealed = cipher.doFinal(call.getString("value").getBytes(UTF_8));
            String value = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(sealed, Base64.NO_WRAP);
            if (prefs().edit().putString(name, value).commit()) call.resolve();
            else call.reject("Could not save");
        } catch (Exception e) {
            call.reject("Could not seal this value");
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        try {
            String name = call.getString("name");
            String saved = prefs().getString(name, null);
            JSObject answer = new JSObject();
            if (saved != null) {
                String[] parts = saved.split("\\.");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                cipher.updateAAD(name.getBytes(UTF_8));
                answer.put("value", new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), UTF_8));
            }
            call.resolve(answer);
        } catch (Exception e) {
            call.reject("Could not open this value");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        if (prefs().edit().remove(call.getString("name")).commit()) call.resolve();
        else call.reject("Could not remove this value");
    }

    @PluginMethod
    public void widgets(PluginCall call) {
        Context c = getContext();
        c.getSharedPreferences("widgets", Context.MODE_PRIVATE).edit().putString("json", call.getString("json")).apply();
        DeskWidget.refresh(c);
        call.resolve();
    }
}
