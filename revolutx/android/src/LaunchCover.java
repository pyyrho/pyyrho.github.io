package app.revolutx.android;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.AnimatedVectorDrawable;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;

/** One small native animation covers startup, including the first WebView draw. */
final class LaunchCover extends FrameLayout {
  private static boolean shown;
  private final AnimatedVectorDrawable motion;
  private long earliest;
  private boolean ready, leaving;
  private final Runnable exit = this::finish;

  LaunchCover(Context context, boolean restoring) {
    super(context);
    setBackgroundColor(0xff17191c);
    SharedPreferences prefs = context.getSharedPreferences("appearance", 0);
    String mode = prefs.getString("opening", "always");
    boolean animate = !restoring && !"never".equals(mode)
        && (!"session".equals(mode) || !shown)
        && prefs.getBoolean("moves", true) && ValueAnimator.areAnimatorsEnabled();
    ImageView mark = new ImageView(context);
    mark.setImageResource(animate ? R.drawable.launch_motion : R.drawable.launch_symbol);
    mark.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    motion = animate ? (AnimatedVectorDrawable) mark.getDrawable() : null;
    addView(mark, new LayoutParams(-2, -2, Gravity.CENTER));
    setContentDescription(animate ? "Abrindo o Revolutx. Toque para pular a animação." : "Abrindo o Revolutx");
    setClickable(true);
    if (animate) setOnClickListener(v -> {
      earliest = 0;
      if (ready) finish();
    });
  }

  @Override protected void onAttachedToWindow() {
    super.onAttachedToWindow();
    if (motion != null) {
      shown = true;
      earliest = SystemClock.uptimeMillis() + 1440;
      motion.start();
    }
  }

  void reveal() {
    if (ready || !isAttachedToWindow()) return;
    ready = true;
    long delay = earliest - SystemClock.uptimeMillis();
    if (delay > 0) postDelayed(exit, delay);
    else finish();
  }

  private void finish() {
    if (leaving || !isAttachedToWindow()) return;
    leaving = true;
    removeCallbacks(exit);
    setClickable(false);
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    if (motion == null || !ValueAnimator.areAnimatorsEnabled()) removeCover();
    else animate().alpha(0f).setDuration(200).withEndAction(this::removeCover).start();
  }

  private void removeCover() {
    if (getParent() instanceof ViewGroup) ((ViewGroup) getParent()).removeView(this);
  }

  @Override protected void onDetachedFromWindow() {
    removeCallbacks(exit);
    animate().cancel();
    if (motion != null) motion.stop();
    super.onDetachedFromWindow();
  }
}
