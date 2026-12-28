import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Amazon/Flipkart-style hover zoom for the main product image. On a desktop with a mouse,
// hovering shows a lens over the image and a large zoomed view beside it, over the product
// details. Touch screens have no hover, so there the image just opens on tap (onOpen).

const GAP = 16;            // space between the image card and the zoomed view
const MIN_PANE_WIDTH = 280; // too little room beside the image: don't show the zoomed view

// Lens and background placement for pointer position (px, py) inside an image of size
// (w, h), shown in a pane of size (paneW, paneH) at magnification `zoom`.
export const zoomGeometry = ({ px, py, w, h, paneW, paneH, zoom }) => {
  const lensW = Math.min(w, paneW / zoom);
  const lensH = Math.min(h, paneH / zoom);
  const left = Math.max(0, Math.min(px - lensW / 2, w - lensW));
  const top = Math.max(0, Math.min(py - lensH / 2, h - lensH));
  return {
    lens: { left, top, width: lensW, height: lensH },
    backgroundSize: `${w * zoom}px ${h * zoom}px`,
    backgroundPosition: `${-left * zoom}px ${-top * zoom}px`,
  };
};

// Sharper zoom for larger source images, but always at least 2x and at most 3x.
export const zoomLevel = (naturalWidth, shownWidth) =>
  Math.min(3, Math.max(2, shownWidth > 0 ? naturalWidth / shownWidth : 2));

const canHover = () =>
  typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const ProductImageZoom = ({ src, alt, className = '', onOpen }) => {
  const imgRef = useRef(null);
  const [zoom, setZoom] = useState(null);

  const hide = useCallback(() => setZoom(null), []);

  const update = useCallback((e) => {
    const img = imgRef.current;
    if (!img || !canHover()) return;
    const rect = img.getBoundingClientRect();
    const card = (img.closest('[data-zoom-anchor]') || img).getBoundingClientRect();
    const left = card.right + GAP;
    const paneW = Math.min(card.width, window.innerWidth - left - GAP);
    if (paneW < MIN_PANE_WIDTH || rect.width === 0) { setZoom(null); return; }
    const paneH = card.height;
    const level = zoomLevel(img.naturalWidth, rect.width);
    const g = zoomGeometry({
      px: e.clientX - rect.left, py: e.clientY - rect.top,
      w: rect.width, h: rect.height, paneW, paneH, zoom: level,
    });
    // The lens is drawn inside the card, so offset it by where the image sits in the card
    const lens = { ...g.lens, left: g.lens.left + rect.left - card.left, top: g.lens.top + rect.top - card.top };
    setZoom({ ...g, lens, pane: { left, top: card.top, width: paneW, height: paneH } });
  }, []);

  // A scroll moves the image away from the pointer, so close the zoom; also on a new image.
  useEffect(() => {
    if (!zoom) return undefined;
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [zoom, hide]);
  useEffect(hide, [src, hide]);

  return (
    <>
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={`${className} ${onOpen ? 'cursor-zoom-in' : ''} lg:cursor-crosshair`}
        onMouseEnter={update}
        onMouseMove={update}
        onMouseLeave={hide}
        onClick={onOpen}
        draggable={false}
      />
      {/* The card around the image (data-zoom-anchor) is position: relative */}
      {zoom && (
        <span
          aria-hidden="true"
          data-testid="zoom-lens"
          className="pointer-events-none absolute rounded-md border border-slate-400/70 bg-white/35"
          style={zoom.lens}
        />
      )}
      {zoom && createPortal(
        <div
          aria-hidden="true"
          data-testid="zoom-pane"
          className="pointer-events-none fixed z-[70] rounded-2xl border border-slate-200 bg-white bg-no-repeat shadow-2xl"
          style={{ ...zoom.pane, backgroundImage: `url("${src}")`, backgroundSize: zoom.backgroundSize, backgroundPosition: zoom.backgroundPosition }}
        />,
        document.body,
      )}
    </>
  );
};

export default ProductImageZoom;
