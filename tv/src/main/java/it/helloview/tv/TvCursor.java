// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.SystemClock;
import android.view.*;
import android.webkit.WebView;
import android.widget.FrameLayout;

// Local fallback for custom widgets that expose no keyboard focus target.
final class TvCursor {
    private final FrameLayout root;
    private final WebView ui;
    private final View dot;
    private final int radius;
    private float x,y;

    TvCursor(FrameLayout root, WebView ui) {
        this.root=root;
        this.ui=ui;
        radius=Math.max(6, Math.round(9*ui.getResources().getDisplayMetrics().density));
        dot=new View(ui.getContext());
        GradientDrawable shape=new GradientDrawable();
        shape.setShape(GradientDrawable.OVAL);
        shape.setColor(0xDB265AFF);
        shape.setStroke(3,Color.WHITE);
        dot.setBackground(shape);
        root.addView(dot,new FrameLayout.LayoutParams(2*radius,2*radius));
        x=ui.getWidth()/2f;
        y=ui.getHeight()/2f;
        place();
    }
    private void place(){
        x=Math.max(2,Math.min(ui.getWidth()-2,x));
        y=Math.max(2,Math.min(ui.getHeight()-2,y));
        dot.setX(ui.getLeft()+x-radius);
        dot.setY(ui.getTop()+y-radius);
    }
    boolean handle(KeyEvent e){
        int key=e.getKeyCode();
        boolean ok=key==KeyEvent.KEYCODE_DPAD_CENTER||key==KeyEvent.KEYCODE_ENTER;
        if(!ok && TvPolicy.direction(key)==null)return false;
        if(e.getAction()!=KeyEvent.ACTION_DOWN)return true;
        if(ok){
            if(e.getRepeatCount()==0)tap(ui,x,y);
        } else {
            int step=Math.max(5,ui.getWidth()/(e.getRepeatCount()>3?30:110));
            x+=key==21?-step:key==22?step:0;
            y+=key==19?-step:key==20?step:0;
            place();
        }
        return true;
    }
    static void tap(WebView view,float x,float y) {
        long now=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}){
            MotionEvent event=MotionEvent.obtain(now,now,action,x,y,0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            view.dispatchTouchEvent(event);
            event.recycle();
        }
    }
    void close(){root.removeView(dot);}
}
