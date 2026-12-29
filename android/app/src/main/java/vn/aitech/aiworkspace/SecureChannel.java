package vn.aitech.aiworkspace;

import android.content.Context;
import android.util.Log;
import java.util.function.Consumer;

/** Cầu JNI tới bộ kết nối bảo mật viết bằng Rust (src-tauri/secure-channel-android). */
final class SecureChannel {

    private static volatile Consumer<String> listener;
    private static boolean ready;

    private SecureChannel() {}

    /** Gọi từ luồng giao diện. Máy không nạp được thư viện thì trả false, ứng dụng dùng HTTPS như trước. */
    static synchronized boolean prepare(Context context, String setup, Consumer<String> onStatus) {
        listener = onStatus;
        if (ready) return true;
        try {
            System.loadLibrary("secure_channel");
            String error = init(context, setup);
            ready = error.isEmpty();
            if (!ready) Log.w("SecureChannel", error);
        } catch (UnsatisfiedLinkError | RuntimeException e) {
            Log.w("SecureChannel", "Không mở được bộ kết nối", e);
        }
        return ready;
    }

    private static native String init(Context context, String setup);

    static native String call(String command, String args);

    // Rust gọi ba hàm dưới đây, từ luồng riêng của bộ kết nối
    static void onStatus(String status) {
        Consumer<String> current = listener;
        if (current != null) current.accept(status);
    }

    static byte[] seal(byte[] data) throws Exception {
        return ChannelVault.seal(data);
    }

    static byte[] open(byte[] data) throws Exception {
        return ChannelVault.open(data);
    }
}
