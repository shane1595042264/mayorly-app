package app.mayorly;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;

@CapacitorPlugin(name = "Dictation", permissions = {
    @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
})
public class Dictation extends Plugin {
    private SpeechRecognizer active;
    private String last = "";

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "listen");
        } else listen(call);
    }

    @PermissionCallback
    private void listen(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            call.reject("Allow microphone access to dictate");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(getContext()) || active != null) {
                call.reject("Dictation is unavailable");
                return;
            }
            try {
                active = SpeechRecognizer.createSpeechRecognizer(getContext());
                active.setRecognitionListener(new Heard(active));
                Intent speech = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                speech.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                speech.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                active.startListening(speech);
                call.resolve();
            } catch (RuntimeException e) {
                release();
                call.reject("Could not start dictation");
            }
        });
    }

    private void release() {
        SpeechRecognizer old = active;
        active = null;
        last = "";
        if (old != null) old.destroy();
    }

    private void finish() {
        if (active == null) return;
        JSObject result = new JSObject();
        result.put("text", last);
        release();
        notifyListeners("final", result);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            // Some recognizers only report words after stopListening.
            SpeechRecognizer owner = active;
            if (owner != null) {
                owner.stopListening();
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    if (owner == active) finish();
                }, 2500);
            }
            call.resolve();
        });
    }

    @Override protected void handleOnPause() { finish(); }
    @Override protected void handleOnDestroy() { release(); }

    private class Heard implements RecognitionListener {
        private final SpeechRecognizer owner;
        Heard(SpeechRecognizer owner) { this.owner = owner; }

        private void read(Bundle data) {
            List<String> lines = data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (lines != null && !lines.isEmpty()) last = lines.get(0);
        }

        @Override public void onPartialResults(Bundle data) {
            if (owner != active) return;
            read(data);
            JSObject result = new JSObject();
            result.put("text", last);
            notifyListeners("partial", result);
        }
        @Override public void onResults(Bundle data) {
            if (owner != active) return;
            read(data);
            finish();
        }
        @Override public void onError(int code) { if (owner == active) finish(); }
        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rms) {}
        @Override public void onBufferReceived(byte[] data) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int type, Bundle params) {}
    }
}
