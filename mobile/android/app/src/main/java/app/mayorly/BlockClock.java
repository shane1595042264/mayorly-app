package app.mayorly;

// A widget's clock uses uptime. The page and the notification use wall time.
final class BlockClock {
    static long base(long target, long now, long elapsed) {
        return elapsed + (target - now);
    }

    static int progress(long start, long end, long now) {
        if (now <= start) return 0;
        if (now >= end) return 100;
        return (int) (100.0 * (now - start) / (end - start));
    }
}
