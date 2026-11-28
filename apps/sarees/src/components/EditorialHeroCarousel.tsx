import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

export type EditorialHeroSlide = {
  id: string;
  imageSrc: string;
  imageAlt: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  primaryCta: { label: string; to: string };
  secondaryCta: { label: string; to: string };
};

export function EditorialHeroCarousel({ slides }: { slides: EditorialHeroSlide[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const prevBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const pendingTargetRef = useRef<number | null>(null);
  const settledIndexRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [liveStatus, setLiveStatus] = useState("");

  const readNearestSlideIndex = useCallback((): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const width = track.clientWidth;
    if (width <= 0) return 0;
    const raw = Math.round(track.scrollLeft / width);
    return Math.max(0, Math.min(slides.length - 1, raw));
  }, [slides.length]);

  const scrollToSlide = useCallback(
    (targetIndex: number) => {
      const track = trackRef.current;
      if (!track || slides.length === 0) return;
      const wrapped = ((targetIndex % slides.length) + slides.length) % slides.length;
      pendingTargetRef.current = wrapped;
      setActiveIndex(wrapped);
      track.scrollTo({ left: wrapped * track.clientWidth });
    },
    [slides.length]
  );

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const onSettled = () => {
      const idx = readNearestSlideIndex();
      pendingTargetRef.current = null;
      setActiveIndex(idx);
      if (idx !== settledIndexRef.current) {
        settledIndexRef.current = idx;
        setLiveStatus(`Slide ${idx + 1} of ${slides.length}: ${slides[idx]?.title ?? ""}`);
      }
    };

    const supportsScrollEnd = "onscrollend" in track;

    const onScroll = () => {
      if (pendingTargetRef.current === null) {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          const idx = readNearestSlideIndex();
          setActiveIndex((prev) => (prev === idx ? prev : idx));
        });
      }
      if (!supportsScrollEnd) {
        if (settleTimerRef.current !== null) globalThis.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = globalThis.setTimeout(onSettled, 140);
      }
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    if (supportsScrollEnd) {
      track.addEventListener("scrollend", onSettled);
    }

    return () => {
      track.removeEventListener("scroll", onScroll);
      if (supportsScrollEnd) {
        track.removeEventListener("scrollend", onSettled);
      }
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (settleTimerRef.current !== null) globalThis.clearTimeout(settleTimerRef.current);
    };
  }, [readNearestSlideIndex, slides]);

  if (slides.length === 0) return null;

  return (
    <section
      className="koskii-hero"
      aria-roledescription="carousel"
      aria-label="Featured Nistta Saree collections"
    >
      <div className="koskii-hero__controls">
        <button
          ref={prevBtnRef}
          type="button"
          className="koskii-hero__arrow koskii-hero__arrow--prev"
          aria-label="Previous featured collection"
          onClick={() => scrollToSlide(activeIndex - 1)}
        >
          ‹
        </button>
        <button
          ref={nextBtnRef}
          type="button"
          className="koskii-hero__arrow koskii-hero__arrow--next"
          aria-label="Next featured collection"
          onClick={() => scrollToSlide(activeIndex + 1)}
        >
          ›
        </button>
      </div>

      <div
        ref={trackRef}
        className="koskii-hero__track"
        tabIndex={0}
        role="group"
        aria-label="Collection slides"
      >
        {slides.map((slide, index) => (
          <div
            key={slide.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${slides.length}`}
            className="koskii-hero__slide"
          >
            <img
              src={slide.imageSrc}
              alt={slide.imageAlt}
              className="koskii-hero__img"
              width={1600}
              height={900}
              fetchPriority={index === 0 ? "high" : "low"}
              loading={index === 0 ? undefined : "lazy"}
              decoding="async"
            />
            <div className="koskii-hero__scrim" aria-hidden="true" />
            <div className="koskii-hero__content">
              <p className="koskii-hero__eyebrow">{slide.eyebrow}</p>
              <h1 className="koskii-hero__title">{slide.title}</h1>
              <p className="koskii-hero__subtitle">{slide.subtitle}</p>
              <div className="koskii-hero__actions">
                <Link to={slide.primaryCta.to} className="koskii-btn koskii-btn--primary">
                  {slide.primaryCta.label}
                </Link>
                <Link to={slide.secondaryCta.to} className="koskii-btn koskii-btn--ghost">
                  {slide.secondaryCta.label}
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="shell-brand-sr" role="status" aria-live="polite">
        {liveStatus}
      </p>

      <nav className="koskii-hero__markers" aria-label="Choose a featured collection slide">
        {slides.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            className="koskii-hero__marker"
            aria-label={`Show slide ${index + 1}: ${slide.title}`}
            aria-current={index === activeIndex ? "true" : undefined}
            onClick={() => scrollToSlide(index)}
          >
            <span className="koskii-hero__marker-dot" aria-hidden="true" />
          </button>
        ))}
      </nav>
    </section>
  );
}
