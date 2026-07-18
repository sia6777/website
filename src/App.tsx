import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { motion } from "motion/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const EASE = [0.25, 0.1, 0.25, 1] as const;

const VIDEO_LEFT =
  "https://d8j0ntlcm91z4.cloudfront.net/user_39ca84eAE1ODL9hbR5VhoEj8tBf/hf_20260625_154433_532a85d3-dabf-4265-b8bd-19ac6af31842.mp4";
const VIDEO_RIGHT =
  "https://d8j0ntlcm91z4.cloudfront.net/user_39ca84eAE1ODL9hbR5VhoEj8tBf/hf_20260625_154401_a664f076-b971-4557-8728-40ef9ea4c49b.mp4";

const IMAGES = [
  "hf_20260629_104530_521b2f85-c0f3-4d0e-9704-b578315b4cb9.png",
  "hf_20260629_103711_76ccdb8b-5043-4f47-9c54-4379713393ea.png",
  "hf_20260629_103728_394f6a1b-85e2-4386-a4f6-408472a0a5b7.png",
  "hf_20260629_103739_86743e0e-16a7-4bee-bf38-dd67985344dc.png",
  "hf_20260629_103748_b2215dc8-a3a7-470d-b19a-5b87fa7d0c37.png",
  "hf_20260629_103758_e919ce72-5c9d-4b87-9be6-d7647b34825c.png",
  "hf_20260629_103808_013583d0-3386-4547-9832-37c7d8edb3ac.png",
  "hf_20260629_103937_a0c49d0a-33eb-4ead-aea6-c1baf241acbc.png",
  "hf_20260629_103956_d18ed8fd-7b6f-4b86-91f9-20010fe38670.png",
  "hf_20260629_104034_ba5a9963-87ff-4008-a545-6bd686c088b5.png",
].map(
  (name) =>
    `https://images.higgs.ai/?default=1&output=webp&url=${encodeURIComponent(
      `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/${name}`
    )}&w=1920&q=85`
);

const SYMBOLS = ["8", "$", "^^", "%", "/"];

const CAPTION =
  "When switching between videos near the center, do not reset currentTime to 0 abruptly. Add a small dead zone: if cursor is within +/-50px of center, keep both videos at currentTime = 0 and show whichever was last active.";

type Breakpoint = "mobile" | "tablet" | "desktop";

function getBreakpoint(): Breakpoint {
  const w = window.innerWidth;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
}

function useBreakpoint(): Breakpoint {
  const [bp, setBp] = useState<Breakpoint>(getBreakpoint);
  useEffect(() => {
    const onResize = () => setBp(getBreakpoint());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return bp;
}

/**
 * Scattered grid: one image per row at a hopping column, plus a second image
 * every 3rd row. Empty cells are -1.
 */
function buildLayout(count: number, cols: number): number[][] {
  const rows: number[][] = [];
  let i = 0;
  let r = 0;
  while (i < count) {
    const row = new Array<number>(cols).fill(-1);
    const a = (r * 2 + (r % 2)) % cols;
    row[a] = i++;
    if (r % 3 === 0 && i < count) {
      let b = (a + 2) % cols;
      if (b === a) b = (a + 1) % cols;
      row[b] = i++;
    }
    rows.push(row);
    r++;
  }
  return rows;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export default function App() {
  const bp = useBreakpoint();
  const isMobile = bp === "mobile";
  const isTablet = bp === "tablet";
  const isDesktop = bp === "desktop";
  const isTouch = useMemo(
    () =>
      typeof window !== "undefined" &&
      ("ontouchstart" in window || navigator.maxTouchPoints > 0),
    []
  );

  const cols = isMobile ? 2 : isTablet ? 3 : 4;
  const layout = useMemo(() => buildLayout(IMAGES.length, cols), [cols]);

  const spacerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const leftVideoRef = useRef<HTMLVideoElement>(null);
  const rightVideoRef = useRef<HTMLVideoElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);
  const buyRef = useRef<HTMLDivElement>(null);
  const symbolRef = useRef<HTMLSpanElement>(null);

  const loadedRef = useRef({ left: false, right: false });
  const [videosReady, setVideosReady] = useState(false);

  const markLoaded = (side: "left" | "right") => {
    loadedRef.current[side] = true;
    if (loadedRef.current.left && loadedRef.current.right) {
      setVideosReady(true);
    }
  };

  // Black panel slides up over the video during the first viewport of scroll.
  useGSAP(() => {
    const panel = panelRef.current;
    if (!panel) return;
    gsap.fromTo(
      panel,
      { y: () => window.innerHeight },
      {
        y: 0,
        ease: "none",
        scrollTrigger: {
          start: 0,
          end: () => window.innerHeight,
          scrub: true,
          invalidateOnRefresh: true,
        },
      }
    );
  });

  // RAF-driven scroll choreography: card scaling, phase 2 wrapper translation,
  // outro reveal, and desktop video scrubbing.
  useEffect(() => {
    const spacer = spacerRef.current;
    const panel = panelRef.current;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!spacer || !panel || !wrap || !canvas) return;

    let maxScroll = 0;
    let cards: { el: HTMLElement; top: number; h: number }[] = [];

    const measure = () => {
      const vh = window.innerHeight;
      maxScroll = Math.max(0, wrap.scrollHeight - vh);
      spacer.style.height = `${vh + maxScroll + 2 * vh}px`;
      cards = Array.from(panel.querySelectorAll<HTMLElement>(".bp-card")).map(
        (el) => ({ el, top: el.offsetTop, h: el.offsetHeight })
      );
      ScrollTrigger.refresh();
    };
    measure();

    const mouse = { x: window.innerWidth / 2 };
    const shown = { side: "right" as "left" | "right" };

    const showVideo = (side: "left" | "right") => {
      if (shown.side === side) return;
      shown.side = side;
      const left = leftVideoRef.current;
      const right = rightVideoRef.current;
      if (left) left.style.display = side === "left" ? "block" : "none";
      if (right) right.style.display = side === "right" ? "block" : "none";
    };

    const onMouseMove = (e: MouseEvent) => {
      mouse.x = e.clientX;
      const cursor = cursorRef.current;
      if (cursor) {
        cursor.style.left = `${e.clientX}px`;
        cursor.style.top = `${e.clientY}px`;
      }
    };
    window.addEventListener("mousemove", onMouseMove);

    let lastSymbol = 0;
    const onScroll = () => {
      const now = performance.now();
      if (now - lastSymbol < 80) return;
      lastSymbol = now;
      const symbol = symbolRef.current;
      if (symbol) {
        symbol.textContent =
          SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)];
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    const onResize = () => measure();
    window.addEventListener("resize", onResize);

    let raf = 0;
    const tick = () => {
      const vh = window.innerHeight;
      const scrollY = window.scrollY;

      // Phase 1: panel still sliding up. Phase 2: inner wrapper scrolls.
      const panelOffset = Math.max(0, vh - scrollY);
      const innerY = Math.min(Math.max(0, scrollY - vh), maxScroll);
      wrap.style.transform = `translateY(${-innerY}px)`;

      for (const c of cards) {
        const top = panelOffset + c.top - innerY;
        const bottom = top + c.h;
        let scale = 0;
        if (bottom > 0 && top < vh) {
          const enter = Math.min(1, (vh - top) / (vh * 0.6));
          const exit = Math.min(1, bottom / (vh * 0.4));
          scale = Math.max(0, Math.min(enter, exit));
        }
        c.el.style.transform = `scale(${scale})`;
      }

      canvas.style.visibility = scrollY >= vh ? "hidden" : "visible";

      // Outro: white overlay, info slide, "view" button, footer.
      const progress = clamp01((scrollY - vh - maxScroll) / (vh - 100));
      const overlay = overlayRef.current;
      if (overlay) overlay.style.opacity = String(progress);
      const info = infoRef.current;
      if (info) {
        const offset = Number(info.dataset.outroOffset ?? 166);
        info.style.transform = `translateY(${-progress * offset}px)`;
      }
      const buy = buyRef.current;
      if (buy) buy.style.transform = `scale(${progress})`;
      const footer = footerRef.current;
      if (footer) footer.style.opacity = String(progress);

      // Desktop (non-touch): scrub videos from cursor X position.
      if (!isTouch) {
        const left = leftVideoRef.current;
        const right = rightVideoRef.current;
        if (left && right) {
          const w = window.innerWidth;
          const center = w / 2;
          const dead = Math.max(30, w * 0.05);
          const x = mouse.x;
          if (x < center - dead) {
            showVideo("right");
            const p = clamp01((center - dead - x) / (center - dead));
            // Only seek once the previous seek has rendered — waiting for
            // !seeking prevents jittery playback.
            if (right.duration && !right.seeking) {
              right.currentTime = p * right.duration;
            }
          } else if (x > center + dead) {
            showVideo("left");
            const p = clamp01((x - (center + dead)) / (w - (center + dead)));
            if (left.duration && !left.seeking) {
              left.currentTime = p * left.duration;
            }
          } else {
            // Dead zone: keep both at 0, show whichever was last active.
            if (left.duration && !left.seeking && left.currentTime !== 0) {
              left.currentTime = 0;
            }
            if (right.duration && !right.seeking && right.currentTime !== 0) {
              right.currentTime = 0;
            }
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [cols, isTouch]);

  // Mobile/tablet: videos alternate playback instead of cursor scrubbing.
  useEffect(() => {
    if (!isTouch) return;
    const left = leftVideoRef.current;
    const right = rightVideoRef.current;
    if (!left || !right) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    left.style.display = "block";
    right.style.display = "none";

    const swap = (show: HTMLVideoElement, hide: HTMLVideoElement) => {
      hide.pause();
      hide.style.display = "none";
      show.style.display = "block";
      show.currentTime = 0;
      show.play().catch(() => {});
    };
    const onLeftEnded = () => swap(right, left);
    const onRightEnded = () => swap(left, right);
    left.addEventListener("ended", onLeftEnded);
    right.addEventListener("ended", onRightEnded);

    if (!reduced) left.play().catch(() => {});

    return () => {
      left.removeEventListener("ended", onLeftEnded);
      right.removeEventListener("ended", onRightEnded);
      left.pause();
      right.pause();
    };
  }, [isTouch]);

  const videoStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
  };

  return (
    <div
      id="scroll-spacer"
      ref={spacerRef}
      className="relative select-none bg-white"
      style={{
        height: "500vh",
        cursor: isDesktop && !isTouch ? "none" : undefined,
      }}
    >
      {/* 1G. Video container */}
      <div
        id="main-canvas"
        ref={canvasRef}
        className="pointer-events-none"
        style={{
          position: "fixed",
          zIndex: 0,
          overflow: "hidden",
          opacity: videosReady ? 1 : 0,
          transition: "opacity 0.3s ease",
          ...(isMobile
            ? {
                left: 0,
                top: 220,
                width: "100vw",
                height: "calc(100vh - 220px)",
              }
            : { inset: 0, width: "100%", height: "100%" }),
        }}
      >
        <video
          ref={leftVideoRef}
          src={VIDEO_LEFT}
          muted
          playsInline
          preload="auto"
          onLoadedData={() => markLoaded("left")}
          style={{ ...videoStyle, display: "none" }}
        />
        <video
          ref={rightVideoRef}
          src={VIDEO_RIGHT}
          muted
          playsInline
          preload="auto"
          onLoadedData={() => markLoaded("right")}
          style={{ ...videoStyle, display: "block" }}
        />
      </div>

      {/* SECTION 2: Black gallery panel */}
      <div
        ref={panelRef}
        style={{
          position: "fixed",
          inset: 0,
          background: "#000",
          zIndex: 10,
          transform: "translateY(100vh)",
        }}
      >
        <div
          ref={wrapRef}
          style={{
            width: "100%",
            paddingTop: "min(400px, 40vh)",
            transform: "translateY(0px)",
          }}
        >
          {layout.map((row, r) => (
            <div
              key={r}
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${cols}, 1fr)`,
              }}
            >
              {row.map((imageIndex, c) =>
                imageIndex === -1 ? (
                  <div key={c} style={{ aspectRatio: "2 / 3" }} />
                ) : (
                  <div
                    key={c}
                    className="bp-card"
                    style={{
                      aspectRatio: "2 / 3",
                      transform: "scale(0)",
                      transformOrigin:
                        c < cols / 2 ? "right bottom" : "left bottom",
                    }}
                  >
                    <img
                      src={IMAGES[imageIndex]}
                      alt=""
                      draggable={false}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                      }}
                    />
                  </div>
                )
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 1I. White outro overlay */}
      <div
        id="outro-overlay"
        ref={overlayRef}
        className="pointer-events-none"
        style={{
          position: "fixed",
          inset: 0,
          background: "#fff",
          opacity: 0,
          zIndex: 12,
        }}
      />

      {/* 1B. Logo */}
      <motion.div
        className="pointer-events-none"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE, delay: 0 }}
        style={{
          position: "fixed",
          top: isMobile ? 16 : 32,
          left: isMobile ? 16 : 32,
          zIndex: 20,
          mixBlendMode: "exclusion",
          width: isMobile ? 124 : isTablet ? 266 : 355,
        }}
      >
        <svg
          width="100%"
          viewBox="0 0 355 110"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <text
            x="0"
            y="84"
            fill="#fff"
            fontFamily="'Inter Tight', sans-serif"
            fontWeight={500}
            fontSize="118"
            letterSpacing="-0.05em"
          >
            prmpt
          </text>
          <circle
            cx="337"
            cy="22"
            r="15"
            stroke="#fff"
            strokeWidth="3"
            fill="none"
          />
          <text
            x="337"
            y="28.5"
            fill="#fff"
            fontFamily="'Inter Tight', sans-serif"
            fontWeight={500}
            fontSize="18"
            textAnchor="middle"
          >
            R
          </text>
        </svg>
      </motion.div>

      {/* 1C. Caption */}
      <motion.p
        className="pointer-events-none"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE, delay: 0.3 }}
        style={{
          position: "fixed",
          left: isMobile ? 16 : 32,
          top: isMobile ? 118 : isTablet ? 180 : 244,
          width: isMobile
            ? "calc(100vw - 32px)"
            : isTablet
              ? "calc(50vw - 48px)"
              : 692,
          zIndex: 20,
          mixBlendMode: "exclusion",
          fontWeight: 500,
          fontSize: 12,
          lineHeight: "140%",
          letterSpacing: "-0.04em",
          color: "#FFFFFF",
        }}
      >
        {CAPTION}
      </motion.p>

      {/* 1D. Header navigation */}
      <motion.header
        className="pointer-events-none"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE, delay: 0.15 }}
        style={{
          position: "fixed",
          top: isMobile ? 16 : 32,
          right: isMobile ? 16 : 32,
          zIndex: 20,
          mixBlendMode: "exclusion",
          width: isMobile ? "auto" : 330,
          height: 30,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {!isMobile && (
          <span
            style={{
              fontWeight: 500,
              fontSize: 15,
              textTransform: "uppercase",
              color: "#fff",
            }}
          >
            ABOUT
          </span>
        )}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: isMobile ? 20 : 50,
          }}
        >
          <svg
            width={isMobile ? 24 : 30}
            height={isMobile ? 24 : 30}
            viewBox="0 0 40 40"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M0 14H40" stroke="#fff" strokeWidth="2.5" />
            <path d="M0 26H40" stroke="#fff" strokeWidth="2.5" />
          </svg>
          <span
            style={{
              fontWeight: 500,
              fontSize: isMobile ? 13 : 15,
              color: "#fff",
            }}
          >
            [ CART ]
          </span>
        </div>
      </motion.header>

      {/* 1E. Product info */}
      <motion.div
        id="outro-info"
        ref={infoRef}
        className="pointer-events-none"
        data-outro-offset={isMobile ? 132 : 166}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, ease: EASE, delay: 0.45 }}
        style={{
          position: "fixed",
          zIndex: 20,
          mixBlendMode: "exclusion",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          ...(isMobile
            ? { left: 0, right: 0, bottom: 48 }
            : { right: 32, bottom: 80, width: 330 }),
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            width: isMobile ? 252 : "100%",
            marginBottom: isMobile ? 12 : 32,
          }}
        >
          <div
            style={{
              position: "relative",
              width: isMobile ? 20 : 30,
              height: isMobile ? 20 : 30,
            }}
          >
            <svg
              viewBox="0 0 40 40"
              width="100%"
              height="100%"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <circle
                cx="20"
                cy="20"
                r="18.75"
                stroke="#fff"
                strokeWidth={isMobile ? 2 : 2.5}
              />
            </svg>
            <span
              id="circle-symbol"
              ref={symbolRef}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 500,
                fontSize: isMobile ? 10 : 15,
                letterSpacing: "-0.04em",
                textTransform: "uppercase",
                color: "#fff",
              }}
            >
              8
            </span>
          </div>
          <div
            style={{
              width: "100%",
              fontWeight: 500,
              fontSize: isMobile ? 20 : 30,
              lineHeight: "100%",
              textAlign: "center",
              letterSpacing: "-0.04em",
              textTransform: "uppercase",
              color: "#fff",
            }}
          >
            ARCHIVE COLLECTION
            <br />
            {'"PROMPT"'}
          </div>
        </div>
        <div
          style={{
            fontWeight: 500,
            fontSize: isMobile ? 60 : 80,
            lineHeight: "100%",
            textAlign: "center",
            letterSpacing: "-0.04em",
            color: "#fff",
          }}
        >
          $97,33
        </div>
      </motion.div>

      {/* 1F. "view" button */}
      <div
        id="outro-buy"
        ref={buyRef}
        className="pointer-events-none"
        style={{
          position: "fixed",
          zIndex: 20,
          mixBlendMode: "exclusion",
          transformOrigin: "right bottom",
          transform: "scale(0)",
          background: "#fff",
          borderRadius: 1335,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          ...(isMobile
            ? { left: 16, right: 16, bottom: 60, height: 100 }
            : { right: 32, bottom: 32, width: 330, height: 174 }),
        }}
      >
        <span
          style={{
            fontWeight: 500,
            fontSize: isMobile ? 72 : 110,
            letterSpacing: "-0.04em",
            color: "#fff",
            mixBlendMode: "exclusion",
          }}
        >
          view
        </span>
      </div>

      {/* 1J. Footer */}
      <div
        id="outro-footer"
        ref={footerRef}
        className="pointer-events-none"
        style={{
          position: "fixed",
          left: 16,
          right: isMobile ? 16 : undefined,
          bottom: isMobile ? 24 : 32,
          zIndex: 20,
          mixBlendMode: "exclusion",
          opacity: 0,
          display: "flex",
          gap: isMobile ? undefined : 80,
          justifyContent: isMobile ? "space-between" : "flex-start",
          fontWeight: 500,
          fontSize: isMobile ? 11 : 13,
          letterSpacing: "-0.02em",
          textTransform: "uppercase",
          color: "#fff",
        }}
      >
        <span>PRMPT (R) 2026</span>
        <span>PRIVACY POLICY</span>
      </div>

      {/* 1A. Custom cursor (desktop only) */}
      {isDesktop && !isTouch && (
        <div
          ref={cursorRef}
          className="pointer-events-none"
          style={{
            position: "fixed",
            left: -100,
            top: -100,
            zIndex: 50,
            transform: "translate(-50%, -50%)",
            mixBlendMode: "exclusion",
          }}
        >
          <svg
            width="48"
            height="48"
            viewBox="0 0 48 48"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle cx="24" cy="24" r="22.75" stroke="#fff" strokeWidth="2.5" />
            <path
              d="M15.5 18h17M24 13.5v6.5c0 7.5-3.5 11.5-9.5 15M25.8 21.5c1.2 6.5 4.2 10 8.7 12.5"
              stroke="#fff"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
