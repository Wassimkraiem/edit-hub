"""HDR phone video (HLG or PQ, BT.2020) to normal colours, as a 3D colour table that every ffmpeg can apply (lut3d).
The usual zscale + tonemap way needs an ffmpeg built with zimg, which Homebrew's on a Mac does not have."""
import numpy as np

def cube(path, transfer, n=33):
    v = np.linspace(0, 1, n); b, g, r = np.meshgrid(v, v, v, indexing='ij'); x = np.stack([r, g, b], -1).reshape(-1, 3)  # red changes fastest
    if transfer == 'smpte2084':  # to light, 1.0 = 100 nits
        p = x ** (1 / 78.84375); x = 100 * (np.maximum(p - .8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / .1593018)
    else:
        x = np.where(x <= .5, x * x / 3, (np.exp((x - .559911) / .178833) + .284669) / 12)
        x = 10 * x ** 1.2
    x = x @ np.array([[1.660491, -.587641, -.07285], [-.12455, 1.1329, -.008349], [-.018151, -.100579, 1.11873]]).T  # BT.2020 to BT.709
    j, peak = .3, 10.; m = np.maximum(x.max(1), 1e-6)  # bright parts bend down (mobius) instead of clipping
    a = -j * j * (peak - 1) / (j * j - 2 * j + peak); c = (j * j - 2 * j * peak + peak) / (peak - 1)
    x = x * (np.where(m <= j, m, (c * c + 2 * c * j + j * j) / (c - a) * (m + a) / (m + c)) / m)[:, None]
    x = np.clip(x, 0, 1) ** (1 / 2.4)
    with open(path, 'w', newline='\n') as f: f.write(f'LUT_3D_SIZE {n}\n'); np.savetxt(f, x, '%.5f')
