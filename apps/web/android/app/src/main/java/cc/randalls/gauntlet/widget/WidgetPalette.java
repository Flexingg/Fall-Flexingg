package cc.randalls.gauntlet.widget;

import android.graphics.Color;
import org.json.JSONObject;

/**
 * The colours the widget paints with: the person's theme colour as worked out by the web app
 * (packages/shared/src/appIcon.ts, widgetPalette) and sent along with each snapshot. Anything
 * missing or malformed (an older app, no palette yet) falls back to the original neon lime.
 */
public final class WidgetPalette {
    public final int accent;
    public final int accentInk;
    public final int ring1;
    public final int ring2;
    public final int ring3;
    /** Dim tinted surface: the ring tracks. */
    public final int wash;

    static final WidgetPalette DEFAULT = new WidgetPalette(null);

    private WidgetPalette(JSONObject o) {
        accent = color(o, "accent", "#c6ff00");
        accentInk = color(o, "accentInk", "#0c0c0d");
        ring1 = color(o, "ring1", "#c6ff00");
        ring2 = color(o, "ring2", "#f2f2f0");
        ring3 = color(o, "ring3", "#8b8b86");
        wash = color(o, "wash", "#26262a");
    }

    /** From the snapshot's "palette" object; null gives the defaults. */
    static WidgetPalette from(JSONObject o) {
        return o == null ? DEFAULT : new WidgetPalette(o);
    }

    private static int color(JSONObject o, String key, String fallback) {
        String v = o == null ? "" : o.optString(key, "");
        try {
            return Color.parseColor(v.isEmpty() ? fallback : v);
        } catch (IllegalArgumentException e) {
            return Color.parseColor(fallback);
        }
    }
}
