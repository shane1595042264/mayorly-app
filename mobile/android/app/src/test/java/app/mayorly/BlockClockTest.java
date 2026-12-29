package app.mayorly;

import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class BlockClockTest {
    @Test
    public void clockAfterRestart() {
        long now = 1800000000000L;
        assertEquals(70000L, BlockClock.base(now + 60000, now, 10000));
        assertEquals(-50000L, BlockClock.base(now - 60000, now, 10000));
    }

    @Test
    public void progressStaysInsideTheBlock() {
        assertEquals(0, BlockClock.progress(1000, 2000, 800));
        assertEquals(25, BlockClock.progress(1000, 2000, 1250));
        assertEquals(100, BlockClock.progress(1000, 2000, 2200));
    }
}
