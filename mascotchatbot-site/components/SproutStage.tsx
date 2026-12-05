"use client";

import { useEffect, useRef } from "react";

/** Transparent Sprout clips. Each mp4 is color stacked on a matte; the matte's
 *  red channel is the alpha. Same packing as the THNK embed dock. */
const STAND = "/sprout/stand.png";
const CLIPS = {
  idle: "/sprout/idle.mp4",
  talk: "/sprout/talk.mp4",
  wave: "/sprout/wave.mp4",
} as const;

type ClipName = keyof typeof CLIPS;

/**
 * Sprout, full figure, at the clip's native aspect (634×720). Plays the idle
 * loop, switches to talk while the dock is speaking, and waves on attention
 * or hero hover. Reduced motion keeps the still.
 */
export default function SproutStage({ variant }: { variant: "hero" | "dock" }) {
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const img = root.querySelector("img");
    const canvas = root.querySelector("canvas");
    if (!img || !canvas) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const video = document.createElement("video");
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.setAttribute("aria-hidden", "true");
    video.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;pointer-events:none";
    root.appendChild(video);

    let raf = 0;
    let alive = true;
    let current: ClipName | "still" = "still";
    let work: HTMLCanvasElement | null = null;
    const ctx = canvas.getContext("2d");

    function syncSize() {
      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      if (!srcW || !srcH || !ctx) return false;
      const maxW = variant === "hero" ? 634 : 420;
      const scale = Math.min(1, maxW / srcW);
      const cw = Math.max(2, Math.round(srcW * scale));
      const ch = Math.max(2, Math.round((srcH / 2) * scale));
      const wh = Math.max(2, Math.round(srcH * scale));
      if (canvas!.width !== cw || canvas!.height !== ch) {
        canvas!.width = cw;
        canvas!.height = ch;
      }
      if (!work) work = document.createElement("canvas");
      if (work.width !== cw || work.height !== wh) {
        work.width = cw;
        work.height = wh;
      }
      return true;
    }

    function draw() {
      if (!alive || !work || !ctx) return;
      if (syncSize() && video.readyState >= 2) {
        const wctx = work.getContext("2d", { willReadFrequently: true });
        if (wctx) {
          const iw = canvas!.width;
          const ih = canvas!.height;
          wctx.drawImage(video, 0, 0, iw, ih * 2);
          const col = wctx.getImageData(0, 0, iw, ih);
          const mat = wctx.getImageData(0, ih, iw, ih);
          const c = col.data;
          const m = mat.data;
          for (let i = 3; i < c.length; i += 4) c[i] = m[i - 3];
          ctx.putImageData(col, 0, 0);
          if (!root!.classList.contains("is-live")) root!.classList.add("is-live");
        }
      }
      if (!video.paused && !video.ended) raf = requestAnimationFrame(draw);
    }

    function play(name: ClipName, loop: boolean) {
      if (!alive || reduce) return;
      if (current === name && video.loop === loop && !video.paused && !video.ended) return;
      current = name;
      const url = CLIPS[name];
      video.loop = loop;
      video.muted = true;
      if (video.getAttribute("src") !== url) {
        video.src = url;
        video.setAttribute("src", url);
      } else {
        try { video.currentTime = 0; } catch { /* seek before metadata */ }
      }
      const pending = video.play();
      if (!pending) return;
      pending.then(() => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }).catch(() => { /* autoplay blocked; a later gesture retries */ });
    }

    function showIdle() { play("idle", true); }

    const onEnded = () => {
      cancelAnimationFrame(raf);
      if (!alive) return;
      if (current === "wave") showIdle();
    };
    video.addEventListener("ended", onEnded);

    let hoverCool = 0;
    let mo: MutationObserver | null = null;
    const cleanups: Array<() => void> = [];

    if (!reduce) showIdle();

    if (variant === "dock") {
      const body = root.closest(".bot-body");
      const sync = () => {
        if (!body || reduce) return;
        if (body.classList.contains("bot-talking")) play("talk", true);
        else if (body.classList.contains("bot-attn")) play("wave", false);
        else if (current !== "wave") showIdle();
      };
      if (body) {
        mo = new MutationObserver(sync);
        mo.observe(body, { attributes: true, attributeFilter: ["class"] });
      }
    } else {
      const stage = root.closest(".hb");
      const onEnter = () => {
        if (reduce || current !== "idle") return;
        const now = Date.now();
        if (now < hoverCool) return;
        hoverCool = now + 8000;
        play("wave", false);
      };
      stage?.addEventListener("pointerenter", onEnter);
      cleanups.push(() => stage?.removeEventListener("pointerenter", onEnter));
    }

    const kick = () => {
      if (reduce) return;
      if (video.paused || video.ended) showIdle();
    };
    document.addEventListener("pointerdown", kick, true);
    cleanups.push(() => document.removeEventListener("pointerdown", kick, true));

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      mo?.disconnect();
      video.removeEventListener("ended", onEnded);
      cleanups.forEach((fn) => fn());
      try { video.pause(); } catch { /* already gone */ }
      video.remove();
    };
  }, [variant]);

  return (
    <span ref={rootRef} className={`sprout-fig sprout-fig-${variant}`}>
      <img src={STAND} alt="" width={634} height={720} draggable={false} />
      <canvas aria-hidden="true" />
    </span>
  );
}
