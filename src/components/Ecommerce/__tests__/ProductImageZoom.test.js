import { zoomGeometry, zoomLevel } from '../ProductImageZoom';

describe('zoomGeometry', () => {
  const base = { w: 400, h: 400, paneW: 600, paneH: 480, zoom: 2.5 };

  it('centres the lens on the pointer and shows that spot in the zoomed view', () => {
    const g = zoomGeometry({ ...base, px: 200, py: 200 });
    // lens is the pane size divided by the zoom
    expect(g.lens).toEqual({ left: 80, top: 104, width: 240, height: 192 });
    expect(g.backgroundSize).toBe('1000px 1000px');
    expect(g.backgroundPosition).toBe('-200px -260px');
  });

  it('keeps the lens inside the image at the edges', () => {
    expect(zoomGeometry({ ...base, px: 0, py: 0 }).lens).toMatchObject({ left: 0, top: 0 });
    expect(zoomGeometry({ ...base, px: 400, py: 400 }).lens).toMatchObject({ left: 160, top: 208 });
  });

  it('never makes the lens bigger than the image', () => {
    const g = zoomGeometry({ w: 100, h: 80, paneW: 600, paneH: 480, zoom: 2, px: 50, py: 40 });
    expect(g.lens).toEqual({ left: 0, top: 0, width: 100, height: 80 });
  });
});

describe('zoomLevel', () => {
  it('uses the source image size, between 2x and 3x', () => {
    expect(zoomLevel(1000, 400)).toBe(2.5);
    expect(zoomLevel(400, 400)).toBe(2);
    expect(zoomLevel(3000, 400)).toBe(3);
    expect(zoomLevel(1000, 0)).toBe(2);
  });
});
