package com.spheriva.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SafetyPermissionsPlugin.class);
        registerPlugin(NativeTrackingPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
