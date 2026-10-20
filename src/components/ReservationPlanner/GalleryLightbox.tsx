'use client';

import Image from 'next/image';
import { type MouseEvent, useCallback, useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowIcon } from '@/components/ui';
import styles from './galleryLightbox.module.css';

type GalleryLightboxProps = {
  images: string[];
  index: number;
  onClose: () => void;
  onIndexChange: (nextIndex: number) => void;
  title: string;
};

/** Distance or flick speed that commits a swipe to the next image. */
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 320;

function GalleryLightbox({
  images,
  index,
  onClose,
  onIndexChange,
  title,
}: GalleryLightboxProps) {
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLImageElement>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const dragEndedAt = useRef(0);
  const total = images.length;

  const step = useCallback(
    (delta: number) => {
      if (total < 2) return;
      onIndexChange((index + delta + total) % total);
    },
    [index, onIndexChange, total],
  );

  /*
   * Dismiss when the click lands beside the photo. `object-fit: contain` only
   * changes how the image is painted — the element still fills the stage — so
   * the letterboxed bands are not their own element and have to be measured
   * from the image's natural proportions.
   */
  function handleStageClick(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return;
    // The click that ends a swipe is not a click on the backdrop.
    if (Date.now() - dragEndedAt.current < 250) return;

    const photo = photoRef.current;
    if (!photo?.naturalWidth || !photo.naturalHeight) {
      onClose();
      return;
    }

    const box = photo.getBoundingClientRect();
    const scale = Math.min(
      box.width / photo.naturalWidth,
      box.height / photo.naturalHeight,
    );
    const width = photo.naturalWidth * scale;
    const height = photo.naturalHeight * scale;
    const left = box.left + (box.width - width) / 2;
    const top = box.top + (box.height - height) / 2;

    const outsidePhoto =
      event.clientX < left ||
      event.clientX > left + width ||
      event.clientY < top ||
      event.clientY > top + height;

    if (outsidePhoto) onClose();
  }

  // Escape closes, arrows navigate, and Tab stays inside the dialog.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
        return;
      }

      if (event.key === 'Home') {
        event.preventDefault();
        onIndexChange(0);
        return;
      }

      if (event.key === 'End') {
        event.preventDefault();
        onIndexChange(total - 1);
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;

      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || active === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, onIndexChange, step, total]);

  // Hold the page still behind the viewer and hand focus back on close.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }

    dialogRef.current?.focus();

    return () => {
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      previouslyFocused?.focus?.();
    };
  }, []);

  // Keep the active thumbnail in view as the image changes.
  useEffect(() => {
    thumbRefs.current[index]?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [index, reduceMotion]);

  // Neighbours stay mounted so arrows and swipes never land on a blank frame.
  const preloaded =
    total > 1
      ? [(index - 1 + total) % total, (index + 1) % total].filter(
          (neighbour) => neighbour !== index,
        )
      : [];

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className={styles.overlay}
      exit={{ opacity: 0 }}
      initial={{ opacity: 0 }}
      onClick={onClose}
      role="presentation"
      transition={{ duration: 0.18 }}
    >
      <motion.div
        animate={{ opacity: 1, scale: 1 }}
        aria-labelledby="gallery-title"
        aria-modal="true"
        className={styles.dialog}
        exit={{ opacity: 0, scale: 0.99 }}
        initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.99 }}
        onClick={(event) => event.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        transition={{ duration: 0.22, ease: [0.22, 0.8, 0.22, 1] }}
      >
        <header className={styles.header}>
          <div className={styles.heading}>
            <p>Gallery</p>
            <h2 id="gallery-title">{title}</h2>
          </div>

          <div className={styles.headerMeta}>
            {total > 1 && (
              <span aria-live="polite" className={styles.counter}>
                {index + 1} / {total}
              </span>
            )}
            <button
              aria-label="Close gallery"
              className={styles.close}
              onClick={onClose}
              type="button"
            >
              <span aria-hidden="true" className={styles.closeGlyph} />
            </button>
          </div>
        </header>

        <div className={styles.stage} onClick={handleStageClick}>
          {/*
            One persistent frame whose src swaps. Mounting a new layer per
            image lets fast navigation stack half-faded copies on top of each
            other, so the image element stays put and the browser paints the
            already-preloaded neighbour in its place.
          */}
          <motion.div
            className={styles.frame}
            drag={total > 1 ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.16}
            onDragEnd={(_event, info) => {
              dragEndedAt.current = Date.now();
              if (
                info.offset.x < -SWIPE_DISTANCE ||
                info.velocity.x < -SWIPE_VELOCITY
              ) {
                step(1);
              } else if (
                info.offset.x > SWIPE_DISTANCE ||
                info.velocity.x > SWIPE_VELOCITY
              ) {
                step(-1);
              }
            }}
          >
            <Image
              alt={`${title} — image ${index + 1} of ${total}`}
              className={styles.photo}
              draggable={false}
              fill
              quality={85}
              ref={photoRef}
              sizes="100vw"
              src={images[index]}
            />
          </motion.div>

          {preloaded.map((neighbour) => (
            <Image
              alt=""
              aria-hidden="true"
              className={styles.preload}
              fill
              key={`preload-${neighbour}`}
              quality={85}
              sizes="100vw"
              src={images[neighbour]}
            />
          ))}

          {total > 1 && (
            <>
              <button
                aria-label="Previous image"
                className={`${styles.control} ${styles.previous}`}
                onClick={() => step(-1)}
                type="button"
              >
                <ArrowIcon direction="previous" />
              </button>
              <button
                aria-label="Next image"
                className={`${styles.control} ${styles.next}`}
                onClick={() => step(1)}
                type="button"
              >
                <ArrowIcon direction="next" />
              </button>
            </>
          )}
        </div>

        {total > 1 && (
          <div className={styles.thumbRail}>
            <ul className={styles.thumbs}>
              {images.map((imageUrl, thumbIndex) => (
                <li key={`${imageUrl}-${thumbIndex}`}>
                  <button
                    aria-current={thumbIndex === index}
                    aria-label={`View image ${thumbIndex + 1}`}
                    className={`${styles.thumb} ${
                      thumbIndex === index ? styles.activeThumb : ''
                    }`}
                    onClick={() => onIndexChange(thumbIndex)}
                    ref={(node) => {
                      thumbRefs.current[thumbIndex] = node;
                    }}
                    type="button"
                  >
                    <Image
                      alt=""
                      fill
                      quality={55}
                      sizes="88px"
                      src={imageUrl}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

export default GalleryLightbox;
