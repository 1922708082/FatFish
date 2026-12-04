import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from "react";
import {
  closePetBody,
  movePetBody,
  scalePetBody,
  type PetSkinClip,
  type PetSkinManifest,
  type PetSkinState,
} from "@/lib/pet/body";

/**
 * 桌宠身体窗口（视频皮肤）
 *
 * 职责边界：本页面只负责「演」——按状态挑一段 webm 播放，处理拖拽/缩放/点击；
 * 不做任何思考、语音或记忆。后续接 Live2D 皮肤时替换本文件的渲染实现即可。
 */
function pickClip(
  manifest: PetSkinManifest | null,
  state: PetSkinState,
  nonce: number
): PetSkinClip | null {
  if (!manifest?.clips?.length) return null;
  const exact = manifest.clips.filter((clip) => clip.state === state);
  const pool = exact.length > 0 ? exact : manifest.clips.filter((clip) => clip.state === "idle");
  const candidates = pool.length > 0 ? pool : manifest.clips;

  const total = candidates.reduce((sum, clip) => sum + Math.max(1, clip.weight ?? 1), 0);
  // nonce 参与计算：同一状态轮换时也能换到下一段
  let cursor = (nonce * 977) % total;
  for (const clip of candidates) {
    cursor -= Math.max(1, clip.weight ?? 1);
    if (cursor < 0) return clip;
  }
  return candidates[0];
}

export default function PetBodyWindowPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manifest, setManifest] = useState<PetSkinManifest | null>(null);
  const [state, setState] = useState<PetSkinState>("idle");
  const [nonce, setNonce] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const dragRef = useRef<{ x: number; y: number; moved: number } | null>(null);
  const scaleRef = useRef(1);

  const clip = useMemo(() => pickClip(manifest, state, nonce), [manifest, state, nonce]);

  // 载入皮肤清单
  useEffect(() => {
    let cancelled = false;
    fetch("/pet/animations.json")
      .then((response) => response.json())
      .then((data: PetSkinManifest) => {
        if (!cancelled) setManifest(data);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 切换片段：换源并循环播放
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !clip) return;
    if (!video.src.endsWith(clip.file)) {
      video.src = `/pet/${clip.file}`;
      video.load();
    }
    video.play().catch(() => {
      /* 自动播放被拦时保持静帧，不影响后续点击 */
    });
  }, [clip]);

  // 待机时定时换一段待机动画，避免一直站桩
  useEffect(() => {
    if (state !== "idle") return;
    const timer = window.setInterval(() => setNonce((value) => value + 1), 15000);
    return () => window.clearInterval(timer);
  }, [state]);

  // 播放结束：反应动作播完回到待机，待机片段继续轮换
  const handleEnded = useCallback(() => {
    setState("idle");
    setNonce((value) => value + 1);
  }, []);

  // 点击：播放一段反应动作（不改变窗口位置）
  const react = useCallback(() => {
    setState("react");
    setNonce((value) => value + 1);
  }, []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { x: event.screenX, y: event.screenY, moved: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.screenX - drag.x;
    const dy = event.screenY - drag.y;
    if (dx === 0 && dy === 0) return;
    drag.x = event.screenX;
    drag.y = event.screenY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const ratio = window.devicePixelRatio || 1;
    void movePetBody(dx * ratio, dy * ratio).catch(() => {});
  }, []);

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      // 位移很小视为点击，播一段反应动作
      if (drag && drag.moved < 6) react();
    },
    [react]
  );

  // 滚轮缩放（0.6~2.0，每次 5%）
  const handleWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const next = Math.min(2, Math.max(0.6, scaleRef.current + (event.deltaY > 0 ? -0.05 : 0.05)));
    if (Math.abs(next - scaleRef.current) < 0.001) return;
    scaleRef.current = next;
    void scalePetBody(next).catch(() => {});
  }, []);

  // 右键：关闭身体窗口
  const handleContextMenu = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    void closePetBody().catch(() => {});
  }, []);

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      onContextMenu={handleContextMenu}
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
        background: "transparent",
        cursor: dragRef.current ? "grabbing" : "grab",
        touchAction: "none",
        userSelect: "none",
      }}
    >
      {clip ? (
        <video
          ref={videoRef}
          src={`/pet/${clip.file}`}
          autoPlay
          muted
          playsInline
          loop={state === "idle" || state === "work" || state === "sleep"}
          onEnded={handleEnded}
          onError={() => setLoadFailed(true)}
          style={{
            maxWidth: "100%",
            maxHeight: "100%",
            objectFit: "contain",
            pointerEvents: "none",
            // VP9-alpha webm 由 Chromium 直接渲染透明通道，无需额外遮罩
            background: "transparent",
          }}
        />
      ) : (
        // 素材未就绪时的占位身体，保证窗口不会是「看不见但挡住点击」的死区
        <div
          style={{
            width: 160,
            height: 200,
            marginBottom: 20,
            borderRadius: "48% 48% 44% 44%",
            border: loadFailed ? "2px dashed rgba(255,255,255,0.6)" : "2px solid rgba(255,255,255,0.4)",
            background: "rgba(120, 190, 255, 0.28)",
            color: "rgba(255,255,255,0.9)",
            fontSize: 12,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
          }}
        >
          {loadFailed ? "皮肤素材缺失" : "皮肤加载中"}
        </div>
      )}
    </div>
  );
}
