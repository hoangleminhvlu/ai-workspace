package vn.aitech.aiworkspace;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** Kết nối bảo mật qua Contact Point cho giao diện (src/services/channelState.js). Lệnh và trạng thái giống bản Windows, Linux. */
@CapacitorPlugin(name = "SecureChannel")
public class SecureChannelPlugin extends Plugin {

    // Một luồng: các lệnh chạy đúng thứ tự giao diện gọi
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private boolean available;

    @Override
    public void load() {
        try {
            JSONObject setup = new JSONObject()
                .put("dir", new File(getContext().getNoBackupFilesDir(), "secure-channel").getPath())
                .put("origin", getBridge().getLocalUrl());
            if (BuildConfig.CHANNEL_TEST_DNS.length() > 0) setup.put("test_dns", BuildConfig.CHANNEL_TEST_DNS);
            available = SecureChannel.prepare(getContext().getApplicationContext(), setup.toString(), this::onStatus);
        } catch (JSONException e) {
            available = false;
        }
    }

    private void onStatus(String status) {
        try {
            notifyListeners("status", new JSObject(status));
        } catch (JSONException ignored) {
            // Rust luôn gửi JSON hợp lệ
        }
    }

    @PluginMethod
    public void call(PluginCall call) {
        String command = call.getString("command", "");
        String args = call.getObject("args", new JSObject()).toString();
        if (!available) {
            call.reject("Máy này chưa dùng được kết nối bảo mật");
            return;
        }
        worker.execute(() -> {
            try {
                JSObject reply = new JSObject(SecureChannel.call(command, args));
                if (reply.has("error")) call.reject(reply.getString("error"));
                else call.resolve(reply);
            } catch (JSONException | RuntimeException e) {
                call.reject(e.toString());
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}
