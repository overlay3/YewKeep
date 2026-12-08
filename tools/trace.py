import sys, numpy as np, potrace
from PIL import Image
def trace(path, out, color_test, w=None, turd=40):
    im = Image.open(path).convert('RGBA'); W,H = im.size
    a = np.array(im).astype(int)
    mask = color_test(a)
    bmp = potrace.Bitmap(mask)
    plist = bmp.trace(turdsize=turd, alphamax=1.0, opticurve=True, opttolerance=0.2)
    parts=[]
    for curve in plist:
        s=curve.start_point; d=[f"M{s.x:.1f} {s.y:.1f}"]
        for seg in curve.segments:
            if seg.is_corner: d.append(f"L{seg.c.x:.1f} {seg.c.y:.1f}L{seg.end_point.x:.1f} {seg.end_point.y:.1f}")
            else: d.append(f"C{seg.c1.x:.1f} {seg.c1.y:.1f} {seg.c2.x:.1f} {seg.c2.y:.1f} {seg.end_point.x:.1f} {seg.end_point.y:.1f}")
        d.append('Z'); parts.append(''.join(d))
    open(out,'w').write(' '.join(parts)); print(out, len(plist), 'paths', W, H)
green = lambda a: (a[:,:,3]>128)&(a[:,:,1]<110)&(a[:,:,0]<90)
red = lambda a: (a[:,:,3]>128)&(a[:,:,0]>120)&(a[:,:,1]<110)
trace('sprig.png','sprig_green.d',green)
trace('sprig.png','sprig_red.d',red)
trace('wordmark.png','word_green.d',green)
trace('wordmark.png','word_red.d',red)
