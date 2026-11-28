"use client";

// Opt-in daily reminder via on-device local notifications. Shown ONLY inside the
// installed app where the native LocalNotifications plugin exists — never on the
// website, and never on an older build that predates the plugin. Each device
// schedules its own notification at the user's chosen LOCAL time, so there's no
// 00:00-UTC blast and no server/timezone logic.
import { useState, useEffect, type ChangeEvent } from "react";
import { LocalNotifications } from "@capacitor/local-notifications";
import { track } from "@/src/adapters/browser/analytics";
import { capacitor } from "@/src/adapters/browser/capacitor";
import { PixelSwitch } from "@/components/cabinet";

const NOTIF_ID = 1;
const KEY_ON = "picxle-reminder-on";
const KEY_TIME = "picxle-reminder-time";

const C = {
  cream: "var(--cream)",
  dim: "var(--creamDim)",
  blue: "var(--blue)",
  line: "var(--line)",
  ink:  "var(--ink)",
  ink2: "var(--ink2)",
};

export default function DailyReminder() {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [time, setTime] = useState("09:00");
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    try {
      const cap = capacitor();
      // Must be the installed NATIVE app — not the website. isPluginAvailable
      // alone is true on web too (the plugin ships a web implementation), which
      // is why the toggle wrongly appeared on the site.
      // `?.()` = "call it only if it exists", so this is safe on the website.
      const native = cap?.isNativePlatform?.() === true;
      const ok = native && cap?.isPluginAvailable?.("LocalNotifications") === true;
      setAvailable(ok);
      if (ok) {
        const t = localStorage.getItem(KEY_TIME);
        if (t) setTime(t);
        setEnabled(localStorage.getItem(KEY_ON) === "1");
      }
    } catch {}
  }, []);

  // "07:30" -> { hour: 7, minute: 30 }, falling back to 09:00 for junk.
  const parse = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return { hour: Number.isFinite(h) ? h : 9, minute: Number.isFinite(m) ? m : 0 };
  };

  async function scheduleAt(t: string) {
    const { hour, minute } = parse(t);
    await LocalNotifications.cancel({ notifications: [{ id: NOTIF_ID }] });
    await LocalNotifications.schedule({
      notifications: [{
        id: NOTIF_ID,
        title: "Picxle",
        body: "Today's puzzle is ready 🧩", // 🧩
        schedule: { on: { hour, minute }, repeats: true },
      }],
    });
  }

  async function enableReminder(t: string): Promise<boolean> {
    try {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== "granted") perm = await LocalNotifications.requestPermissions();
      if (perm.display !== "granted") { setDenied(true); return false; }
      setDenied(false);
      await scheduleAt(t);
      return true;
    } catch {
      return false;
    }
  }

  const onToggle = async () => {
    if (!enabled) {
      const ok = await enableReminder(time);
      if (ok) {
        setEnabled(true);
        try { localStorage.setItem(KEY_ON, "1"); localStorage.setItem(KEY_TIME, time); } catch {}
        track("reminder_enabled", { time });
      }
    } else {
      try { await LocalNotifications.cancel({ notifications: [{ id: NOTIF_ID }] }); } catch {}
      setEnabled(false);
      try { localStorage.setItem(KEY_ON, "0"); } catch {}
      track("reminder_disabled");
    }
  };

  const onTimeChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const t = e.target.value || "09:00";
    setTime(t);
    try { localStorage.setItem(KEY_TIME, t); } catch {}
    if (enabled) {
      try { await scheduleAt(t); track("reminder_time_changed", { time: t }); } catch {}
    }
  };

  if (!available) return null;

  return (
    <div style={{
      width: "100%",
      boxSizing: "border-box",
      marginTop: 26,
      padding: "14px 16px",
      background: C.ink2,
      border: `3px solid ${C.line}`,
      boxShadow: `6px 6px 0 var(--shadow)`,
      animation: "fadeUp .35s .7s ease both",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontFamily: "var(--font-display), monospace", fontSize: 13, color: C.cream }}>
          Daily reminder
        </span>
        <PixelSwitch on={enabled} onClick={onToggle} label="Daily reminder on or off" />
      </div>

      {enabled && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14 }}>
          <span style={{ fontSize: 13, color: C.dim }}>Remind me at</span>
          <input
            type="time"
            value={time}
            onChange={onTimeChange}
            style={{
              // 16px stops iPhones auto-zooming the page when this is tapped.
              fontFamily: "inherit", fontSize: 16, color: C.cream,
              background: C.ink, border: `3px solid ${C.line}`,
              borderRadius: 0, padding: "4px 8px",
            }}
          />
        </div>
      )}

      {denied && (
        <p style={{ fontSize: 12, color: C.dim, margin: "12px 0 0", lineHeight: 1.5 }}>
          Notifications are blocked. Turn them on for Picxle in your phone&apos;s Settings to get the reminder.
        </p>
      )}
    </div>
  );
}
