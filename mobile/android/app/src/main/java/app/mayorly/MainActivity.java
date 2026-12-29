package app.mayorly;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(AuthSession.class);
        registerPlugin(Kept.class);
        registerPlugin(LiveActivity.class);
        registerPlugin(Phone.class);
        registerPlugin(Dictation.class);
        super.onCreate(state);
    }
}
