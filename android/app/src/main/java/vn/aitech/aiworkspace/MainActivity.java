package vn.aitech.aiworkspace;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureChannelPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
