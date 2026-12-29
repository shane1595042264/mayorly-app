package app.mayorly;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AuthSession")
public class AuthSession extends Plugin {
    private PluginCall pending;
    // The two flows use the same scheme but must not accept each other's replies.
    private String expected;

    @PluginMethod
    public void start(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", ""));
        String path = url.getPath();
        boolean importing = path != null && path.matches("/movein/[a-z]+/start");
        if (!"https".equals(url.getScheme()) || (!importing && !"/phone/signin".equals(path))
                || !"mayorly".equals(call.getString("callbackScheme"))) {
            call.reject("Invalid sign-in address");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (pending != null) {
                call.reject("Sign-in already open");
                return;
            }
            expected = importing ? "movein" : "signed-in";
            pending = call;
            // A null session asks for a Custom Tab. Other browsers handle an ordinary VIEW.
            Intent open = new Intent(Intent.ACTION_VIEW, url);
            Bundle extras = new Bundle();
            extras.putBinder("android.support.customtabs.extra.SESSION", null);
            open.putExtras(extras);
            open.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1);
            try {
                getActivity().startActivity(open);
            } catch (RuntimeException e) {
                pending = null;
                call.reject("Could not open the browser");
            }
        });
    }

    // BridgeActivity forwards the singleTask activity's new intent before it resumes.
    @Override
    protected void handleOnNewIntent(Intent intent) {
        Uri back = intent.getData();
        if (pending == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || back == null
                || !"mayorly".equals(back.getScheme()) || !expected.equals(back.getAuthority())) return;
        JSObject result = new JSObject();
        result.put("url", back.toString());
        pending.resolve(result);
        pending = null;
    }

    @Override
    protected void handleOnResume() {
        if (pending == null) return;
        pending.reject("cancelled", "CANCELLED");
        pending = null;
    }
}
