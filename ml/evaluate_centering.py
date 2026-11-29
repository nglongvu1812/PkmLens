"""Fit border thresholds on procedural cards, freeze them, then check new seeds.

These scenes have exact normalized-pixel labels and no physical-mm calibration.
The loss is false measurements first, then missed valid measurements and ratio MAE.
"""
import argparse
from dataclasses import asdict
from functools import lru_cache
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from cardlens_ai.centering import CenteringPolicy, measure, score_borders


@lru_cache(maxsize=60)
def sample(seed: int, kind: str = 'bordered') -> tuple:
    rng = np.random.default_rng(seed)
    borders = rng.integers(14, 44, size=4).tolist()
    left, right, top, bottom = borders
    colors = [(220, 185, 35), (170, 174, 181), (213, 214, 203)]
    color = np.array(colors[seed % len(colors)])
    pixels = np.broadcast_to(color, (880, 630, 3)).copy().astype(float)
    pixels += rng.normal(0, rng.uniform(0, 14), pixels.shape)
    interior = rng.integers(20, 230, (880-top-bottom, 630-left-right, 3), dtype='uint8')
    interior = cv2.GaussianBlur(interior, (7, 7), 0)
    pixels[top:880-bottom, left:630-right] = interior
    if kind == 'borderless':
        pixels = cv2.GaussianBlur(rng.integers(0, 255, pixels.shape, dtype='uint8'), (5, 5), 0)
    elif kind == 'occluded':
        pixels[:440, :60] = [15, 35, 65]
    elif kind == 'decorative':
        # A decorative rectangle inside a textured outer region must abstain.
        pixels = rng.integers(40, 220, pixels.shape, dtype='uint8')
        cv2.rectangle(pixels, (left, top), (629-right, 879-bottom), (240, 240, 240), 3)
    pixels = np.uint8(np.clip(pixels, 0, 255))
    corners = np.float32([[150, 60], [780, 60], [780, 940], [150, 940]])
    angle = float(rng.uniform(-170, 170))
    rotation = cv2.getRotationMatrix2D((465, 500), angle, .72)
    corners = cv2.transform(corners[None], rotation)[0]
    if kind == 'tilted':
        corners[1] = .65*corners[1]+.35*corners[0]
    source = np.float32([[0, 0], [629, 0], [629, 879], [0, 879]])
    frame = cv2.warpPerspective(pixels, cv2.getPerspectiveTransform(source, corners), (1000, 1000),
                                borderValue=(40, 50, 60))
    return Image.fromarray(frame), corners, borders if kind == 'bordered' else None


def evaluate(policy: CenteringPolicy, seeds: range) -> dict:
    measured = correct = false = known = 0
    errors = []
    for seed in seeds:
        kind = ('bordered', 'bordered', 'borderless', 'occluded', 'decorative', 'tilted')[seed % 6]
        image, corners, truth = sample(seed, kind)
        value = measure(image, corners, ['detected']*4, [.98]*4, policy)
        if truth is not None:
            known += 1
        if value['status'] == 'measured':
            measured += 1
            if truth is None:
                false += 1
                continue
            expected = score_borders(truth)
            error = max(abs(value[k]-expected[k]) for k in ('left_pct', 'top_pct'))
            px_error = max(abs(value[k]-v) for k, v in zip(('left_px','right_px','top_px','bottom_px'), truth))
            errors.append(error)
            if error <= 2 and px_error <= 3:
                correct += 1
            else:
                false += 1
    return {'samples': len(seeds), 'valid_border_samples': known, 'measured': measured,
            'correct': correct, 'false_measurements': false,
            'correct_coverage': correct/known, 'ratio_mae': float(np.mean(errors)) if errors else None}


def calibrate(output: Path) -> dict:
    search = []
    for support in (.65, .75, .85):
        for band_std in (10., 18.):
            for confidence in (.7, .8, .9):
                policy = CenteringPolicy(confidence, support, band_std)
                metrics = evaluate(policy, range(1000, 1060))
                search.append({'policy': asdict(policy), 'metrics': metrics})
    feasible = [r for r in search if r['metrics']['false_measurements'] == 0 and r['metrics']['correct'] > 0]
    if not feasible:
        raise ValueError('no_safe_centering_thresholds_on_fit')
    selected = max(feasible, key=lambda r: (r['metrics']['correct'], -r['metrics']['ratio_mae'],
                                           r['policy']['min_confidence'], r['policy']['min_edge_support'],
                                           -r['policy']['max_band_std']))
    policy = CenteringPolicy(**selected['policy'])
    check, test = evaluate(policy, range(2000, 2060)), evaluate(policy, range(3000, 3060))
    passed = all(m['false_measurements'] == 0 and m['correct_coverage'] >= .5 for m in (check, test))
    result = {'data_kind': 'procedural_synthetic', 'physical_camera': False,
              'selection': '60 fit seeds only, 60 frozen check seeds and 60 frozen test seeds',
              'objective': 'zero false measurements, max correct coverage, min ratio MAE, stricter ties',
              'policy': selected['policy'], 'fit': selected['metrics'], 'check': check, 'test': test,
              'passed': passed, 'search': search,
              'source_sha256': {
                  'evaluator': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  'centering': hashlib.sha256((Path(__file__).parents[1]/'services/ai/cardlens_ai/centering.py').read_bytes()).hexdigest()}}
    output.write_text(json.dumps(result, indent=2), encoding='utf-8')
    if not passed:
        raise ValueError('frozen_centering_thresholds_failed_check')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    cv2.setNumThreads(2)
    result = calibrate(args.output)
    print(json.dumps({k: v for k, v in result.items() if k != 'search'}))
