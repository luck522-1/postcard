package io.github.luck5221.postcards;

import android.content.pm.PackageInfo;
import android.os.Build;
import androidx.webkit.WebViewCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "GiftInfo")
public class GiftInfo extends Plugin {
    @PluginMethod
    public void read(PluginCall call) {
        try {
            PackageInfo app = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            PackageInfo web = WebViewCompat.getCurrentWebViewPackage(getContext());
            JSObject info = new JSObject();
            info.put("model", Build.MODEL);
            info.put("android", Build.VERSION.RELEASE);
            info.put("web", web == null ? "暂时读不到" : web.versionName);
            info.put("version", app.versionName);
            info.put("free", getContext().getFilesDir().getUsableSpace());
            call.resolve(info);
        } catch (Exception error) {
            call.reject("暂时读不到手机信息，请重新打开试试。");
        }
    }
}
